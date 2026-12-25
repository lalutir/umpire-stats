// Managing seasons: create, change the dates, and roll the competitions of one season over into
// another. Nothing is deleted. Every change writes its audit row in the same transaction.

import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { normalizeName } from '../../names';
import { AUDIT_ACTIONS, writeAudit, type AuditAction, type AuditDetail } from '../auth/audit';
import type { AppDatabase } from './client';
import type { Database, DbTransaction } from './revisions';
import { competition, season } from './schema';

export interface ManageContext {
	db: AppDatabase;
	now: () => Date;
	userId: string | null;
	ipHash?: string | null;
}

/** A refusal with nothing changed: the form field (or '_form') and the code of its text. */
export class ManageError extends Error {
	constructor(
		readonly field: string,
		readonly code: string
	) {
		super(`${field}: ${code}`);
		this.name = 'ManageError';
	}
}

/** One immediate transaction with the time of the change. */
export function change<T>(context: ManageContext, run: (tx: DbTransaction, at: Date) => T): T {
	const at = context.now();
	return context.db.transaction((tx) => run(tx, at), { behavior: 'immediate' });
}

/** The audit row of one management change, by the logged-in user. */
export function auditChange(
	tx: DbTransaction,
	context: ManageContext,
	at: Date,
	action: AuditAction,
	entity: 'season' | 'competition' | 'team' | 'venue' | 'tournament' | 'tournament_day',
	entityId: string,
	detail?: AuditDetail
): void {
	const { userId, ipHash } = context;
	writeAudit(tx, at, { action, userId, ipHash, entity, entityId, detail });
}

export function liveSeason(db: Database, id: string) {
	return db
		.select()
		.from(season)
		.where(and(eq(season.id, id), isNull(season.deletedAt)))
		.get();
}

export interface SeasonRow {
	id: string;
	label: string;
	startDate: string | null;
	endDate: string | null;
	competitions: number;
}

/** Live seasons, newest first. */
export function listSeasons(db: AppDatabase): SeasonRow[] {
	const counts = new Map(
		db
			.select({ seasonId: competition.seasonId, n: count() })
			.from(competition)
			.where(isNull(competition.deletedAt))
			.groupBy(competition.seasonId)
			.all()
			.map((row) => [row.seasonId, row.n])
	);
	return db
		.select({
			id: season.id,
			label: season.label,
			startDate: season.startDate,
			endDate: season.endDate
		})
		.from(season)
		.where(isNull(season.deletedAt))
		.orderBy(desc(season.label))
		.all()
		.map((row) => ({ ...row, competitions: counts.get(row.id) ?? 0 }));
}

/** 1 August to 31 July, unless other dates are given. */
function datesOf(label: string, start: string | null, end: string | null) {
	const [from, to] = label.split('-');
	const startDate = start ?? `${from}-08-01`;
	const endDate = end ?? `${to}-07-31`;
	if (startDate > endDate) throw new ManageError('end', 'dates_order');
	return { startDate, endDate };
}

function insertSeason(
	tx: DbTransaction,
	context: ManageContext,
	at: Date,
	input: { label: string; start: string | null; end: string | null }
): string {
	const now = at.toISOString();
	const { id } = tx
		.insert(season)
		.values({
			label: input.label,
			...datesOf(input.label, input.start, input.end),
			createdAt: now,
			updatedAt: now
		})
		.returning({ id: season.id })
		.get();
	auditChange(tx, context, at, AUDIT_ACTIONS.seasonCreated, 'season', id);
	return id;
}

export function createSeason(
	context: ManageContext,
	input: { label: string; start: string | null; end: string | null }
): string {
	return change(context, (tx, at) => {
		// A label is unique over all rows.
		if (tx.select().from(season).where(eq(season.label, input.label)).get()) {
			throw new ManageError('label', 'season_exists');
		}
		return insertSeason(tx, context, at, input);
	});
}

export function updateSeasonDates(
	context: ManageContext,
	input: { id: string; start: string | null; end: string | null }
): void {
	change(context, (tx, at) => {
		const current = liveSeason(tx, input.id);
		if (!current) throw new ManageError('_form', 'not_found');
		const dates = datesOf(current.label, input.start, input.end);
		if (dates.startDate === current.startDate && dates.endDate === current.endDate) return;
		tx.update(season)
			.set({ ...dates, updatedAt: at.toISOString() })
			.where(eq(season.id, current.id))
			.run();
		auditChange(tx, context, at, AUDIT_ACTIONS.seasonUpdated, 'season', current.id);
	});
}

/**
 * Copies the live, not archived, not international competitions of one season into another, which
 * is created when it does not exist. A name the target already had is skipped, so a second run
 * creates nothing. The source season is not touched. Returns the number of competitions created.
 */
export function rolloverSeason(
	context: ManageContext,
	input: { from: string; to: string }
): { seasonId: string; created: number } {
	return change(context, (tx, at) => {
		const source = liveSeason(tx, input.from);
		if (!source) throw new ManageError('from', 'not_found');
		if (source.label === input.to) throw new ManageError('to', 'season_same');
		const target = tx.select().from(season).where(eq(season.label, input.to)).get();
		if (target && target.deletedAt !== null) throw new ManageError('to', 'season_exists');
		const seasonId =
			target?.id ?? insertSeason(tx, context, at, { label: input.to, start: null, end: null });

		const liveOf = (id: string) =>
			tx
				.select()
				.from(competition)
				.where(and(eq(competition.seasonId, id), isNull(competition.deletedAt)))
				.all();
		const local = (row: { scope: string }) => row.scope !== 'international';
		const taken = new Set(
			liveOf(seasonId)
				.filter(local)
				.map((row) => normalizeName(row.name))
		);
		const copies = liveOf(source.id).filter(
			(row) => local(row) && row.archivedAt === null && !taken.has(normalizeName(row.name))
		);
		const now = at.toISOString();
		for (const row of copies) {
			tx.insert(competition)
				.values({
					name: row.name,
					scope: row.scope,
					discipline: row.discipline,
					level: row.level,
					classGroup: row.classGroup,
					notes: row.notes,
					seasonId,
					createdAt: now,
					updatedAt: now
				})
				.run();
		}
		auditChange(tx, context, at, AUDIT_ACTIONS.seasonRollover, 'season', seasonId, {
			count: copies.length
		});
		return { seasonId, created: copies.length };
	});
}
