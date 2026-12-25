// Match repository, the write side: create, edit, soft delete, restore, and set or remove a grade
// or a feedback note.
// Every write runs in one immediate transaction that also inserts the match_revision, so a change
// and its revision commit together or not at all. Nothing here deletes a row: "delete" sets
// deleted_at. Reads live in match-queries.ts.
//
// Every function takes the connection or a transaction handle (Database). Given a transaction, the
// write nests as a savepoint: a failure rolls back that write only, and the caller's transaction
// decides about the rest. The importer uses this to make one import run one transaction.

import { and, eq, getTableColumns, isNull } from 'drizzle-orm';
import type { GradeSource, RevisionReason } from '../../enums';
import { amsterdamDate, nowIso } from '../../time';
import { isUuidV7 } from '../../uuid';
import {
	latestRevision,
	recordRevision,
	SNAPSHOT_VERSION,
	snapshotNotes,
	type Database,
	type DbTransaction,
	type MatchSnapshot,
	type RevisionContext
} from './revisions';
import { match, matchGrade, matchNote, matchRevision, team, venue } from './schema';
import { LinkError, resolveLink, type TournamentLink } from './tournament-link';

export type MatchRow = typeof match.$inferSelect;
export type GradeRow = typeof matchGrade.$inferSelect;
export type NoteRow = typeof matchNote.$inferSelect;

export class MatchRepositoryError extends Error {
	constructor(message: string) {
		super(message);
		this.name = new.target.name;
	}
}
export class MatchNotFoundError extends MatchRepositoryError {}
/** The match is soft deleted: restore it before changing it. */
export class MatchDeletedError extends MatchRepositoryError {}
/** The input is not acceptable (bad instant, date mismatch, field that cannot be edited). */
export class InvalidMatchError extends MatchRepositoryError {}
/** The match got a newer revision than the one the caller has seen. */
export class StaleRevisionError extends MatchRepositoryError {}
/** There is no such revision of this match, or its snapshot has a shape this code cannot read. */
export class UnknownRevisionError extends MatchRepositoryError {}

/** Columns the repository manages itself. */
type Managed = 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'kickoffAt';

/** Match fields a caller may set. kickoffAt is an instant: a Date or an ISO string with offset. */
export type MatchFields = Omit<typeof match.$inferInsert, Managed> & {
	kickoffAt?: string | Date | null;
};
/** seasonId and scope are required; everything else has a default or may stay unknown (NULL). */
export type NewMatchInput = MatchFields & {
	/** Client-generated UUID v7 for idempotent creates (offline entry, imports). */
	id?: string;
};
export type MatchPatch = Partial<MatchFields>;

export interface GradeInput {
	source: GradeRow['source'];
	/** 1 to 10. A grade that was not given is no row at all, never 0. */
	score10: number;
	formVersion?: GradeRow['formVersion'];
	/** Item scores as a JSON array or object; stored as JSON text. */
	itemScores?: unknown[] | Record<string, unknown> | null;
	rawTotal?: number | null;
	rawMax?: number | null;
	submittedAt?: string | null;
	authorName?: string | null;
	attachmentId?: string | null;
}

export interface NoteInput {
	source: NoteRow['source'];
	/** Plain text with LF line breaks; '' is a cleared note. */
	body: string;
	authorName?: string | null;
	authoredAt?: string | null;
	/** Set for a change by hand, null for text as an import wrote it. */
	editedAt?: string | null;
}

export interface WriteOptions {
	/** Clock for created_at, updated_at and the revision. Tests inject a fixed one. */
	now?: () => string;
	/** Recorded in match_revision.changed_by (the user id, once there is a user table). */
	changedBy?: string | null;
	/** Reason of the revision, instead of the usual one for the call ('import' for the importer). */
	reason?: RevisionReason;
}

const NOT_EDITABLE = new Set<string>(['id', 'createdAt', 'updatedAt', 'deletedAt']);
const EDITABLE_FIELDS = Object.keys(getTableColumns(match)).filter((key) => !NOT_EDITABLE.has(key));
// A create may also carry the client-generated id, but never the managed columns.
const CREATABLE_FIELDS = new Set<string>(['id', ...EDITABLE_FIELDS]);
const GRADE_FIELDS = [
	'score10',
	'formVersion',
	'itemScoresJson',
	'rawTotal',
	'rawMax',
	'submittedAt',
	'authorName',
	'attachmentId'
] as const;

/** Where a match came from is not something an earlier version may change. */
const IDENTITY_FIELDS = ['source', 'externalId'] as const;
export type RestorableMatchField = Exclude<
	keyof typeof match.$inferSelect,
	'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | (typeof IDENTITY_FIELDS)[number]
>;

/**
 * The match fields that restoring a version writes, with their names in a snapshot. The history
 * view shows exactly these, so what it reports and what a restore changes cannot drift apart.
 */
export const RESTORABLE_MATCH_FIELDS = EDITABLE_FIELDS.filter(
	(key) => !(IDENTITY_FIELDS as readonly string[]).includes(key)
).map((key) => ({
	key: key as RestorableMatchField,
	column: getTableColumns(match)[key as RestorableMatchField].name
}));

/** The same for a grade: its fields and their names in a snapshot. */
export const RESTORABLE_GRADE_FIELDS = GRADE_FIELDS.map((key) => ({
	key,
	column: getTableColumns(matchGrade)[key].name
}));

// An ISO 8601 instant with an explicit offset. new Date('2026-09-12 10:00') would be read in the
// server's time zone, so strings without Z or an offset are refused. Captures: year, month, day, hour.
const INSTANT_WITH_OFFSET =
	/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Date parsing rolls an impossible day over to the next month (2026-02-30 becomes 2026-03-02) and
 * accepts hour 24 as midnight of the next day. Stored silently, that would move a match, so the
 * calendar date and hour as written are checked first.
 */
function isRealWallClock(parts: RegExpExecArray): boolean {
	const [year, month, day, hour] = parts.slice(1).map(Number);
	if (hour > 23) return false;
	// setUTCFullYear takes the year literally; Date.UTC maps 0 to 99 onto 1900 to 1999.
	const probe = new Date(0);
	probe.setUTCFullYear(year, month - 1, day);
	return (
		probe.getUTCFullYear() === year &&
		probe.getUTCMonth() === month - 1 &&
		probe.getUTCDate() === day
	);
}

function normaliseKickoff(value: string | Date): string {
	let date: Date;
	if (value instanceof Date) {
		date = value;
	} else {
		const parts = INSTANT_WITH_OFFSET.exec(value);
		date = parts && isRealWallClock(parts) ? new Date(value) : new Date(Number.NaN);
	}
	if (Number.isNaN(date.getTime())) {
		throw new InvalidMatchError(
			`kickoffAt must be an ISO 8601 instant with Z or an offset, got ${String(value)}`
		);
	}
	return date.toISOString();
}

/**
 * kickoffAt becomes a normalised UTC instant. match_date is the Europe/Amsterdam date of the
 * kickoff: derived when only the kickoff is given, checked when both are.
 */
function resolveDates(
	input: { kickoffAt?: string | Date | null; matchDate?: string | null },
	current?: { kickoffAt: string | null; matchDate: string | null }
): { kickoffAt?: string | null; matchDate?: string | null } {
	const result: { kickoffAt?: string | null; matchDate?: string | null } = {};
	if (input.kickoffAt !== undefined) {
		result.kickoffAt = input.kickoffAt === null ? null : normaliseKickoff(input.kickoffAt);
	}
	if (input.matchDate !== undefined) result.matchDate = input.matchDate;

	const kickoff = result.kickoffAt !== undefined ? result.kickoffAt : (current?.kickoffAt ?? null);
	if (kickoff) {
		const derived = amsterdamDate(kickoff);
		if (result.matchDate === undefined && result.kickoffAt) result.matchDate = derived;
		const matchDate =
			result.matchDate !== undefined ? result.matchDate : (current?.matchDate ?? null);
		if (matchDate !== null && matchDate !== derived) {
			throw new InvalidMatchError(
				`matchDate ${matchDate} is not the Europe/Amsterdam date of kickoffAt ${kickoff} (${derived})`
			);
		}
	}
	return result;
}

/** Only a transaction handle has rollback(); the connection does not. */
function isTransaction(db: Database): db is DbTransaction {
	return typeof (db as { rollback?: unknown }).rollback === 'function';
}

function write<T>(
	db: Database,
	options: WriteOptions,
	run: (tx: DbTransaction, context: RevisionContext) => T
): T {
	const context: RevisionContext = {
		now: (options.now ?? nowIso)(),
		changedBy: options.changedBy ?? null
	};
	// Inside a transaction a nested transaction is a savepoint.
	if (isTransaction(db)) return db.transaction((tx) => run(tx, context));
	return db.transaction((tx) => run(tx, context), { behavior: 'immediate' });
}

function loadMatch(tx: DbTransaction, id: string): MatchRow {
	const row = tx.select().from(match).where(eq(match.id, id)).get();
	if (!row) throw new MatchNotFoundError(`No match with id ${id}`);
	return row;
}

function loadLiveMatch(tx: DbTransaction, id: string): MatchRow {
	const row = loadMatch(tx, id);
	if (row.deletedAt !== null) {
		throw new MatchDeletedError(`Match ${id} is deleted; restore it before changing it`);
	}
	return row;
}

/** resolveLink with its refusal as the repository's InvalidMatchError. */
function linkFor(
	tx: DbTransaction,
	next: { seasonId: string; matchDate?: string | null } & Partial<TournamentLink>,
	explicit: { tournament: boolean; day: boolean }
): TournamentLink {
	try {
		return resolveLink(
			tx,
			{
				seasonId: next.seasonId,
				matchDate: next.matchDate ?? null,
				tournamentId: next.tournamentId ?? null,
				tournamentDayId: next.tournamentDayId ?? null
			},
			explicit
		);
	} catch (cause) {
		if (cause instanceof LinkError) throw new InvalidMatchError(cause.message);
		throw cause;
	}
}

/** Puts the resolved link in the patch, leaving out what the match already holds. */
function patchLink(patch: Partial<TournamentLink>, link: TournamentLink, current: MatchRow) {
	for (const key of ['tournamentId', 'tournamentDayId'] as const) {
		if (link[key] !== current[key]) patch[key] = link[key];
		else delete patch[key];
	}
}

/**
 * Creates a match and its first revision ('create'). With an `id` that already exists nothing is
 * written and the existing match is returned, so a retried create never makes a duplicate.
 * Throws InvalidMatchError for a field that cannot be set (timestamps, unknown keys), an `id` that
 * is not a UUID v7, or a bad kickoff.
 */
export function createMatch(
	db: Database,
	input: NewMatchInput,
	options: WriteOptions = {}
): MatchRow {
	// The types already forbid these, but input can arrive untyped (a parsed body, an imported row):
	// an unknown or managed key such as deletedAt must not slip into the insert.
	for (const key of Object.keys(input)) {
		if (!CREATABLE_FIELDS.has(key)) throw new InvalidMatchError(`Field cannot be set: ${key}`);
	}
	if (input.id !== undefined && !isUuidV7(input.id)) {
		throw new InvalidMatchError('id must be a lowercase UUID v7 (see uuidv7())');
	}
	return write(db, options, (tx, context) => {
		if (input.id) {
			const existing = tx.select().from(match).where(eq(match.id, input.id)).get();
			if (existing) return existing;
		}
		const { id, kickoffAt, matchDate, ...rest } = input;
		const dates = resolveDates({ kickoffAt, matchDate });
		if (rest.tournamentId || rest.tournamentDayId) {
			linkFor(
				tx,
				{ ...rest, matchDate: dates.matchDate },
				{ tournament: !!rest.tournamentId, day: !!rest.tournamentDayId }
			);
		}
		const inserted = tx
			.insert(match)
			.values({
				...rest,
				...dates,
				...(id ? { id } : {}),
				createdAt: context.now,
				updatedAt: context.now
			})
			.returning()
			.get();
		recordRevision(tx, inserted.id, options.reason ?? 'create', context);
		return inserted;
	});
}

/**
 * Applies a patch ('edit' revision). Only fields that really change are written: a patch that
 * changes nothing writes no revision and does not touch updated_at. Fields set to undefined are
 * ignored. Throws InvalidMatchError for a field that cannot be edited (id, timestamps).
 */
export function updateMatch(
	db: Database,
	id: string,
	patch: MatchPatch,
	options: WriteOptions = {}
): MatchRow {
	for (const key of Object.keys(patch)) {
		if (!EDITABLE_FIELDS.includes(key))
			throw new InvalidMatchError(`Field cannot be edited: ${key}`);
	}
	return write(db, options, (tx, context) => {
		const current = loadLiveMatch(tx, id);
		const dates = resolveDates(patch, current);
		const requested: Record<string, unknown> = { ...patch, ...dates };
		const changes: Record<string, unknown> = {};
		for (const key of EDITABLE_FIELDS) {
			const value = requested[key];
			if (value !== undefined && value !== (current as Record<string, unknown>)[key]) {
				changes[key] = value;
			}
		}
		if (Object.keys(changes).length === 0) return current;

		const next = { ...current, ...changes } as MatchRow;
		if (next.tournamentId || next.tournamentDayId) {
			const link = linkFor(tx, next, {
				tournament: 'tournamentId' in changes,
				day: 'tournamentDayId' in changes
			});
			patchLink(changes, link, current);
			if (Object.keys(changes).length === 0) return current;
		}

		const updated = tx
			.update(match)
			.set({ ...changes, updatedAt: context.now })
			.where(eq(match.id, id))
			.returning()
			.get();
		recordRevision(tx, id, options.reason ?? 'edit', context);
		return updated;
	});
}

function setDeletedAt(
	db: Database,
	id: string,
	deleted: boolean,
	reason: RevisionReason,
	options: WriteOptions
): MatchRow {
	return write(db, options, (tx, context) => {
		const current = loadMatch(tx, id);
		if ((current.deletedAt !== null) === deleted) return current;
		// A match that comes back may point at a tournament or day deleted in the meantime.
		const link =
			!deleted && current.tournamentId
				? linkFor(tx, current, { tournament: false, day: false })
				: {};
		const updated = tx
			.update(match)
			.set({ ...link, deletedAt: deleted ? context.now : null, updatedAt: context.now })
			.where(eq(match.id, id))
			.returning()
			.get();
		recordRevision(tx, id, options.reason ?? reason, context);
		return updated;
	});
}

/** Sets deleted_at ('delete' revision). The row and its grades stay. Already deleted: no-op. */
export function softDeleteMatch(db: Database, id: string, options: WriteOptions = {}): MatchRow {
	return setDeletedAt(db, id, true, 'delete', options);
}

/** Clears deleted_at ('restore' revision). Not deleted: no-op. */
export function restoreMatch(db: Database, id: string, options: WriteOptions = {}): MatchRow {
	return setDeletedAt(db, id, false, 'restore', options);
}

function gradeValues(input: GradeInput): Partial<GradeRow> {
	const values: Partial<GradeRow> = { score10: input.score10 };
	if (input.formVersion !== undefined) values.formVersion = input.formVersion;
	if (input.itemScores !== undefined) {
		values.itemScoresJson = input.itemScores === null ? null : JSON.stringify(input.itemScores);
	}
	if (input.rawTotal !== undefined) values.rawTotal = input.rawTotal;
	if (input.rawMax !== undefined) values.rawMax = input.rawMax;
	if (input.submittedAt !== undefined) values.submittedAt = input.submittedAt;
	if (input.authorName !== undefined) values.authorName = input.authorName;
	if (input.attachmentId !== undefined) values.attachmentId = input.attachmentId;
	return values;
}

function loadLiveGrade(tx: DbTransaction, matchId: string, source: GradeRow['source']) {
	return tx
		.select()
		.from(matchGrade)
		.where(
			and(
				eq(matchGrade.matchId, matchId),
				eq(matchGrade.source, source),
				isNull(matchGrade.deletedAt)
			)
		)
		.get();
}

/**
 * Adds or changes the live grade of one source ('edit' revision of the match). Fields left
 * undefined keep their value on update and are NULL on create. Setting the same values again
 * writes nothing.
 */
export function setGrade(
	db: Database,
	matchId: string,
	input: GradeInput,
	options: WriteOptions = {}
): GradeRow {
	return write(db, options, (tx, context) => {
		loadLiveMatch(tx, matchId);
		const values = gradeValues(input);
		const existing = loadLiveGrade(tx, matchId, input.source);

		if (!existing) {
			const created = tx
				.insert(matchGrade)
				.values({
					...values,
					score10: input.score10,
					matchId,
					source: input.source,
					createdAt: context.now,
					updatedAt: context.now
				})
				.returning()
				.get();
			recordRevision(tx, matchId, options.reason ?? 'edit', context);
			return created;
		}

		const changes: Partial<GradeRow> = {};
		for (const key of GRADE_FIELDS) {
			if (values[key] !== undefined && values[key] !== existing[key]) {
				Object.assign(changes, { [key]: values[key] });
			}
		}
		if (Object.keys(changes).length === 0) return existing;

		const updated = tx
			.update(matchGrade)
			.set({ ...changes, updatedAt: context.now })
			.where(eq(matchGrade.id, existing.id))
			.returning()
			.get();
		recordRevision(tx, matchId, options.reason ?? 'edit', context);
		return updated;
	});
}

/**
 * Soft deletes the live grade of one source ('edit' revision of the match). The grade row stays,
 * with deleted_at set; a later setGrade adds a new row. Returns null when there was no live grade.
 */
export function softDeleteGrade(
	db: Database,
	matchId: string,
	source: GradeRow['source'],
	options: WriteOptions = {}
): GradeRow | null {
	return write(db, options, (tx, context) => {
		loadLiveMatch(tx, matchId);
		const existing = loadLiveGrade(tx, matchId, source);
		if (!existing) return null;
		const updated = tx
			.update(matchGrade)
			.set({ deletedAt: context.now, updatedAt: context.now })
			.where(eq(matchGrade.id, existing.id))
			.returning()
			.get();
		recordRevision(tx, matchId, options.reason ?? 'edit', context);
		return updated;
	});
}

const NOTE_FIELDS = ['body', 'authorName', 'authoredAt', 'editedAt'] as const;

function loadLiveNote(tx: DbTransaction, matchId: string, source: NoteRow['source']) {
	return tx
		.select()
		.from(matchNote)
		.where(
			and(eq(matchNote.matchId, matchId), eq(matchNote.source, source), isNull(matchNote.deletedAt))
		)
		.get();
}

/**
 * Adds or changes the live note of one source ('edit' revision of the match). Fields left undefined
 * keep their value on update and are NULL on create. Setting the same values again writes nothing.
 */
export function setNote(
	db: Database,
	matchId: string,
	input: NoteInput,
	options: WriteOptions = {}
): NoteRow {
	return write(db, options, (tx, context) => {
		loadLiveMatch(tx, matchId);
		const existing = loadLiveNote(tx, matchId, input.source);

		if (!existing) {
			const created = tx
				.insert(matchNote)
				.values({ ...input, matchId, createdAt: context.now, updatedAt: context.now })
				.returning()
				.get();
			recordRevision(tx, matchId, options.reason ?? 'edit', context);
			return created;
		}

		const changes: Partial<NoteRow> = {};
		for (const key of NOTE_FIELDS) {
			if (input[key] !== undefined && input[key] !== existing[key]) {
				Object.assign(changes, { [key]: input[key] });
			}
		}
		if (Object.keys(changes).length === 0) return existing;

		const updated = tx
			.update(matchNote)
			.set({ ...changes, updatedAt: context.now })
			.where(eq(matchNote.id, existing.id))
			.returning()
			.get();
		recordRevision(tx, matchId, options.reason ?? 'edit', context);
		return updated;
	});
}

/**
 * Soft deletes the live note of one source ('edit' revision), for the undo of an import that added
 * it. The owner clearing a note is setNote with an empty body. No live note: nothing happens.
 */
export function softDeleteNote(
	db: Database,
	matchId: string,
	source: NoteRow['source'],
	options: WriteOptions = {}
): void {
	write(db, options, (tx, context) => {
		loadLiveMatch(tx, matchId);
		const existing = loadLiveNote(tx, matchId, source);
		if (!existing) return;
		tx.update(matchNote)
			.set({ deletedAt: context.now, updatedAt: context.now })
			.where(eq(matchNote.id, existing.id))
			.run();
		recordRevision(tx, matchId, options.reason ?? 'edit', context);
	});
}

/**
 * Puts the notes back as a revision had them; returns whether anything was written. What is written
 * counts as changed by hand, so a later import asks before replacing it. A note that revision did
 * not have is cleared, unless the revision is older than the note table: it cannot tell.
 */
function restoreNotes(
	tx: DbTransaction,
	matchId: string,
	snapshot: MatchSnapshot,
	now: string
): boolean {
	const wanted = snapshotNotes(snapshot);
	const live = tx
		.select()
		.from(matchNote)
		.where(and(eq(matchNote.matchId, matchId), isNull(matchNote.deletedAt)))
		.all();
	let changed = false;
	const update = (id: string, values: Partial<NoteRow>) => {
		tx.update(matchNote)
			.set({ ...values, editedAt: now, updatedAt: now })
			.where(eq(matchNote.id, id))
			.run();
		changed = true;
	};
	for (const note of live) {
		const then = wanted.get(note.source as GradeSource);
		if (!then) {
			if (snapshot.notes && note.body !== '') update(note.id, { body: '' });
		} else if (
			then.body !== note.body ||
			then.authorName !== note.authorName ||
			then.authoredAt !== note.authoredAt
		) {
			const { body, authorName, authoredAt } = then;
			update(note.id, { body, authorName, authoredAt });
		}
	}
	const present = new Set<string>(live.map((note) => note.source));
	for (const [source, then] of wanted) {
		if (present.has(source) || then.body === '') continue;
		tx.insert(matchNote)
			.values({ ...then, matchId, source, editedAt: now, createdAt: now, updatedAt: now })
			.run();
		changed = true;
	}
	return changed;
}

/** The columns a merge of duplicate teams or venues, or a cup split, rewrites. */
export type MergeablePatch = Partial<
	Pick<MatchRow, 'homeTeamId' | 'awayTeamId' | 'venueId' | 'competitionId' | 'round'>
>;

/**
 * Points a match at the surviving team or venue of a merge, or at the competition of a cup split
 * ('edit' revision). Unlike updateMatch it also changes soft deleted matches, so a restored one
 * never refers to a merged-away record. Only the columns of MergeablePatch can be written. Nothing
 * to change: nothing is written.
 */
export function repointMatch(
	db: Database,
	id: string,
	patch: MergeablePatch,
	options: WriteOptions = {}
): boolean {
	return write(db, options, (tx, context) => {
		const current = loadMatch(tx, id);
		const changes: MergeablePatch = {};
		for (const key of ['homeTeamId', 'awayTeamId', 'venueId', 'competitionId', 'round'] as const) {
			const value = patch[key];
			if (value !== undefined && value !== current[key]) Object.assign(changes, { [key]: value });
		}
		if (Object.keys(changes).length === 0) return false;
		tx.update(match)
			.set({ ...changes, updatedAt: context.now })
			.where(eq(match.id, id))
			.run();
		recordRevision(tx, id, options.reason ?? 'edit', context);
		return true;
	});
}

/** The record an id stands for today: follows merged_into_id (a loop ends where it started). */
function survivor(tx: DbTransaction, table: typeof team | typeof venue, id: unknown): unknown {
	const seen = new Set<unknown>();
	let current = id;
	while (typeof current === 'string' && !seen.has(current)) {
		seen.add(current);
		const next = tx
			.select({ into: table.mergedIntoId })
			.from(table)
			.where(eq(table.id, current))
			.get()?.into;
		if (!next) break;
		current = next;
	}
	return current;
}

/** A snapshot with its team and venue ids replaced by the records they were merged into. */
function withSurvivors(tx: DbTransaction, snapshot: Record<string, unknown>) {
	const result = { ...snapshot };
	for (const [column, table] of [
		['home_team_id', team],
		['away_team_id', team],
		['venue_id', venue]
	] as const) {
		if (column in result) result[column] = survivor(tx, table, result[column]);
	}
	return result;
}

/** The snapshot's values of the fields that differ from the row. A column it lacks is left alone. */
function differences(
	fields: ReadonlyArray<{ key: string; column: string }>,
	snapshot: Record<string, unknown>,
	row: Record<string, unknown>
): Record<string, unknown> {
	const changes: Record<string, unknown> = {};
	for (const { key, column } of fields) {
		if (column in snapshot && snapshot[column] !== row[key]) changes[key] = snapshot[column];
	}
	return changes;
}

/**
 * Puts the match, its grades and its notes back as they were in an earlier revision, as one new
 * 'restore' revision; the existing revisions stay as they are. A grade the snapshot did not have is
 * soft deleted, one that has gone since is added as a new row. id, source, externalId and deletedAt are
 * never changed. When nothing differs nothing is written. A team or venue that was merged away
 * since is restored as the record it was merged into; when that would make the home and away team
 * the same, InvalidMatchError is thrown.
 *
 * `latestSeen` is the newest revision the caller was looking at. When something was written after
 * it, a restore that would change anything is refused as stale; one with nothing left to change (a
 * second tap on the same button) is not. Throws MatchDeletedError, StaleRevisionError or UnknownRevisionError, with
 * nothing written.
 */
export function restoreRevision(
	db: Database,
	matchId: string,
	revisionNo: number,
	latestSeen: number,
	options: WriteOptions = {}
): { changed: boolean } {
	return write(db, options, (tx, context) => {
		const current = loadLiveMatch(tx, matchId);
		const target = tx
			.select({ json: matchRevision.snapshotJson })
			.from(matchRevision)
			.where(and(eq(matchRevision.matchId, matchId), eq(matchRevision.revisionNo, revisionNo)))
			.get();
		if (!target) throw new UnknownRevisionError(`Match ${matchId} has no revision ${revisionNo}`);
		const snapshot = JSON.parse(target.json) as MatchSnapshot;
		if (snapshot.version !== SNAPSHOT_VERSION) {
			throw new UnknownRevisionError(`Unknown snapshot version: ${String(snapshot.version)}`);
		}

		let changed = false;
		const patch = differences(RESTORABLE_MATCH_FIELDS, withSurvivors(tx, snapshot.match), current);
		const restored: Record<string, unknown> = { ...current, ...patch };
		if (
			('homeTeamId' in patch || 'awayTeamId' in patch) &&
			restored.homeTeamId !== null &&
			restored.homeTeamId === restored.awayTeamId
		) {
			throw new InvalidMatchError('Home and away team would be the same after a merge');
		}
		// A tournament or day that has gone since is not brought back as a dangling link.
		if (restored.tournamentId || restored.tournamentDayId) {
			const link = linkFor(tx, restored as MatchRow, { tournament: false, day: false });
			patchLink(patch, link, current);
		}
		if (Object.keys(patch).length > 0) {
			tx.update(match)
				.set({ ...patch, updatedAt: context.now })
				.where(eq(match.id, matchId))
				.run();
			changed = true;
		}

		const wanted = new Map(
			snapshot.grades
				.filter((grade) => grade.deleted_at === null)
				.map((grade) => [grade.source as GradeRow['source'], grade])
		);
		const live = tx
			.select()
			.from(matchGrade)
			.where(and(eq(matchGrade.matchId, matchId), isNull(matchGrade.deletedAt)))
			.all();
		for (const grade of live) {
			const then = wanted.get(grade.source);
			const changes = then
				? differences(RESTORABLE_GRADE_FIELDS, then, grade)
				: { deletedAt: context.now };
			if (Object.keys(changes).length === 0) continue;
			tx.update(matchGrade)
				.set({ ...changes, updatedAt: context.now })
				.where(eq(matchGrade.id, grade.id))
				.run();
			changed = true;
		}
		const present = new Set(live.map((grade) => grade.source));
		for (const [source, then] of wanted) {
			if (present.has(source)) continue;
			const values = Object.fromEntries(
				RESTORABLE_GRADE_FIELDS.filter(({ column }) => column in then).map(({ key, column }) => [
					key,
					then[column]
				])
			) as Pick<GradeRow, 'score10'>;
			tx.insert(matchGrade)
				.values({ ...values, matchId, source, createdAt: context.now, updatedAt: context.now })
				.run();
			changed = true;
		}

		if (restoreNotes(tx, matchId, snapshot, context.now)) changed = true;

		if (changed) {
			// Checked last, so a retry is no error; throwing rolls the writes above back.
			if (latestRevision(tx, matchId) !== latestSeen) {
				throw new StaleRevisionError(`Match ${matchId} has changed since revision ${latestSeen}`);
			}
			recordRevision(tx, matchId, options.reason ?? 'restore', context);
		}
		return { changed };
	});
}
