// Feedback entries typed by the owner: the writes and the reads. As for matches, every write runs in
// one immediate transaction that also inserts the revision, and nothing is physically deleted.

import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { FeedbackFrom, FeedbackType, PointStatus, RevisionReason } from '../../enums';
import type { FeedbackItem } from '../../feedback-items';
import { nowIso } from '../../time';
import type { AppDatabase } from './client';
import {
	latestFeedbackRevision,
	recordFeedbackRevision,
	type DbTransaction,
	type RevisionContext
} from './revisions';
import { competition, feedbackEntry, feedbackEntryRevision, match, team } from './schema';
import { notDeleted, visible, type ReadOptions } from './soft-delete';

export type FeedbackEntryRow = typeof feedbackEntry.$inferSelect;

export interface FeedbackEntryInput {
	entryDate: string;
	fromKind: FeedbackFrom;
	fromName: string | null;
	type: FeedbackType;
	item: FeedbackItem | null;
	matchId: string | null;
	text: string;
}

/** A refused write: the form field (or '_form') and the code of its Dutch text. */
export class FeedbackEntryError extends Error {
	constructor(
		readonly field: 'match' | 'type' | '_form',
		readonly code: 'match_unknown' | 'match_deleted' | 'type_has_point' | 'stale' | 'deleted'
	) {
		super(`${field}: ${code}`);
		this.name = 'FeedbackEntryError';
	}
}

export class FeedbackEntryNotFoundError extends Error {
	constructor(id: string) {
		super(`No feedback entry with id ${id}`);
		this.name = 'FeedbackEntryNotFoundError';
	}
}

export interface FeedbackWriteOptions {
	now?: () => string;
	changedBy?: string | null;
}

function write<T>(
	db: AppDatabase,
	options: FeedbackWriteOptions,
	run: (tx: DbTransaction, context: RevisionContext) => T
): T {
	const context = { now: (options.now ?? nowIso)(), changedBy: options.changedBy ?? null };
	return db.transaction((tx) => run(tx, context), { behavior: 'immediate' });
}

function load(tx: DbTransaction, id: string): FeedbackEntryRow {
	const row = tx.select().from(feedbackEntry).where(eq(feedbackEntry.id, id)).get();
	if (!row) throw new FeedbackEntryNotFoundError(id);
	return row;
}

function loadLive(tx: DbTransaction, id: string): FeedbackEntryRow {
	const row = load(tx, id);
	if (row.deletedAt !== null) throw new FeedbackEntryError('_form', 'deleted');
	return row;
}

/** A new link must be to a match that exists and is not deleted. */
function checkMatch(tx: DbTransaction, matchId: string | null): void {
	if (matchId === null) return;
	const row = tx
		.select({ deletedAt: match.deletedAt })
		.from(match)
		.where(eq(match.id, matchId))
		.get();
	if (!row) throw new FeedbackEntryError('match', 'match_unknown');
	if (row.deletedAt !== null) throw new FeedbackEntryError('match', 'match_deleted');
}

/** Sets the columns and records the revision. */
function change(
	tx: DbTransaction,
	id: string,
	values: Partial<typeof feedbackEntry.$inferInsert>,
	reason: RevisionReason,
	context: RevisionContext
): void {
	tx.update(feedbackEntry)
		.set({ ...values, updatedAt: context.now })
		.where(eq(feedbackEntry.id, id))
		.run();
	recordFeedbackRevision(tx, id, reason, context);
}

/** With an `id` that already exists nothing is written, so a form posted twice makes one entry. */
export function createFeedbackEntry(
	db: AppDatabase,
	id: string,
	input: FeedbackEntryInput,
	options: FeedbackWriteOptions = {}
): FeedbackEntryRow {
	return write(db, options, (tx, context) => {
		const existing = tx.select().from(feedbackEntry).where(eq(feedbackEntry.id, id)).get();
		if (existing) return existing;
		checkMatch(tx, input.matchId);
		tx.insert(feedbackEntry)
			.values({ ...input, id, createdAt: context.now, updatedAt: context.now })
			.run();
		recordFeedbackRevision(tx, id, 'create', context);
		return load(tx, id);
	});
}

/**
 * Writes what differs from the stored entry; nothing when all is the same. `seen` is the revision
 * the form was made from: an older one that would change something is refused.
 */
export function updateFeedbackEntry(
	db: AppDatabase,
	id: string,
	input: FeedbackEntryInput,
	seen: number,
	options: FeedbackWriteOptions = {}
): { changed: boolean } {
	return write(db, options, (tx, context) => {
		const current = loadLive(tx, id);
		const changed = (Object.keys(input) as (keyof FeedbackEntryInput)[]).some(
			(key) => input[key] !== current[key]
		);
		if (!changed) return { changed };
		if (seen !== latestFeedbackRevision(tx, id)) throw new FeedbackEntryError('_form', 'stale');
		// An unchanged link to a match that was deleted since stays allowed.
		if (input.matchId !== current.matchId) checkMatch(tx, input.matchId);
		if (input.type !== 'tip' && current.pointStatus !== null) {
			throw new FeedbackEntryError('type', 'type_has_point');
		}
		change(tx, id, input, 'edit', context);
		return { changed };
	});
}

/** Makes a tip a development point, moves it along, or (null) stops it being one. */
export function setPointStatus(
	db: AppDatabase,
	id: string,
	status: PointStatus | null,
	options: FeedbackWriteOptions = {}
): { changed: boolean } {
	return write(db, options, (tx, context) => {
		const current = loadLive(tx, id);
		if (current.pointStatus === status) return { changed: false };
		if (current.type !== 'tip') throw new FeedbackEntryError('type', 'type_has_point');
		change(tx, id, { pointStatus: status }, 'edit', context);
		return { changed: true };
	});
}

function setDeletedAt(
	db: AppDatabase,
	id: string,
	deleted: boolean,
	options: FeedbackWriteOptions
): void {
	write(db, options, (tx, context) => {
		if ((load(tx, id).deletedAt !== null) === deleted) return;
		const values = { deletedAt: deleted ? context.now : null };
		change(tx, id, values, deleted ? 'delete' : 'restore', context);
	});
}

export const softDeleteFeedbackEntry = (
	db: AppDatabase,
	id: string,
	options: FeedbackWriteOptions = {}
) => setDeletedAt(db, id, true, options);

export const restoreFeedbackEntry = (
	db: AppDatabase,
	id: string,
	options: FeedbackWriteOptions = {}
) => setDeletedAt(db, id, false, options);

/** What an entry shows of the match it is linked to. */
export interface LinkedMatch {
	id: string;
	date: string | null;
	/** 'Home - Away', else the competition; null when neither is known. */
	name: string | null;
	discipline: string | null;
	deleted: boolean;
}

/** The matches with these ids, or all live ones without `ids`; newest first. */
export function linkedMatches(db: AppDatabase, ids?: readonly string[]): LinkedMatch[] {
	const home = alias(team, 'home_team');
	const away = alias(team, 'away_team');
	return db
		.select({
			id: match.id,
			date: match.matchDate,
			discipline: match.discipline,
			deletedAt: match.deletedAt,
			scope: match.scope,
			homeCountry: match.homeCountry,
			awayCountry: match.awayCountry,
			home: home.name,
			away: away.name,
			competition: competition.name,
			classLabel: match.classLabel
		})
		.from(match)
		.leftJoin(home, eq(home.id, match.homeTeamId))
		.leftJoin(away, eq(away.id, match.awayTeamId))
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.where(ids ? inArray(match.id, [...ids]) : notDeleted(match))
		.orderBy(desc(match.matchDate), desc(match.id))
		.all()
		.map((row) => {
			const international = row.scope === 'international';
			const teams = [
				international ? row.homeCountry : row.home,
				international ? row.awayCountry : row.away
			]
				.filter(Boolean)
				.join(' - ');
			return {
				id: row.id,
				date: row.date,
				name: teams || row.competition || row.classLabel,
				discipline: row.discipline,
				deleted: row.deletedAt !== null
			};
		});
}

export type FeedbackEntryView = FeedbackEntryRow & { match: LinkedMatch | null };

function withMatches(db: AppDatabase, rows: FeedbackEntryRow[]): FeedbackEntryView[] {
	const ids = [...new Set(rows.flatMap((row) => row.matchId ?? []))];
	const matches = new Map(linkedMatches(db, ids).map((found) => [found.id, found]));
	return rows.map((row) => ({ ...row, match: matches.get(row.matchId ?? '') ?? null }));
}

/** Newest first. Only live entries, or with `deleted` only the deleted ones. */
export function listFeedbackEntries(
	db: AppDatabase,
	options: { deleted?: boolean } = {}
): FeedbackEntryView[] {
	const rows = db
		.select()
		.from(feedbackEntry)
		.where(options.deleted ? isNotNull(feedbackEntry.deletedAt) : notDeleted(feedbackEntry))
		.orderBy(desc(feedbackEntry.entryDate), desc(feedbackEntry.id))
		.all();
	return withMatches(db, rows);
}

export function getFeedbackEntry(
	db: AppDatabase,
	id: string,
	options: ReadOptions = {}
): FeedbackEntryView | null {
	const row = db
		.select()
		.from(feedbackEntry)
		.where(and(eq(feedbackEntry.id, id), visible(feedbackEntry, options)))
		.get();
	return row ? withMatches(db, [row])[0] : null;
}

/** Oldest first. */
export function listFeedbackRevisions(db: AppDatabase, entryId: string) {
	return db
		.select()
		.from(feedbackEntryRevision)
		.where(eq(feedbackEntryRevision.entryId, entryId))
		.orderBy(asc(feedbackEntryRevision.revisionNo))
		.all();
}

/** The unfinished development points of all periods, oldest first. */
export function openDevelopmentPoints(db: AppDatabase): FeedbackEntryRow[] {
	return db
		.select()
		.from(feedbackEntry)
		.where(
			and(notDeleted(feedbackEntry), inArray(feedbackEntry.pointStatus, ['open', 'in_progress']))
		)
		.orderBy(asc(feedbackEntry.entryDate), asc(feedbackEntry.id))
		.all();
}
