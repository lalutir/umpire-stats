// Managing competitions: create, edit, archive and unarchive. A competition is never deleted: an
// archived one is no longer suggested, and its matches stay in the list and the statistics. Every
// change writes its audit row in the same transaction.

import { and, asc, count, desc, eq, isNull, ne } from 'drizzle-orm';
import type { CompetitionDetails, CompetitionInput } from '../../competition-form';
import type { ClassGroup, CompetitionScope, Discipline } from '../../enums';
import { normalizeName } from '../../names';
import { AUDIT_ACTIONS } from '../auth/audit';
import type { AppDatabase } from './client';
import type { Database, DbTransaction } from './revisions';
import { competition, match, season, tournament, tournamentGrade, tournamentNote } from './schema';
import { auditChange, change, liveSeason, ManageError, type ManageContext } from './seasons';

export interface CompetitionRow {
	id: string;
	name: string;
	scope: CompetitionScope;
	discipline: Discipline | null;
	level: string | null;
	classGroup: ClassGroup | null;
	seasonId: string | null;
	season: string | null;
	archived: boolean;
	/** Live matches. */
	matches: number;
}

function rows(db: AppDatabase, id?: string, seasonId?: string): CompetitionRow[] {
	const counts = new Map(
		db
			.select({ id: match.competitionId, n: count() })
			.from(match)
			.where(isNull(match.deletedAt))
			.groupBy(match.competitionId)
			.all()
			.map((row) => [row.id, row.n])
	);
	return db
		.select({ competition, season: season.label })
		.from(competition)
		.leftJoin(season, eq(season.id, competition.seasonId))
		.where(
			and(
				isNull(competition.deletedAt),
				id ? eq(competition.id, id) : undefined,
				seasonId ? eq(competition.seasonId, seasonId) : undefined
			)
		)
		.orderBy(desc(season.label), asc(competition.name), asc(competition.id))
		.all()
		.map((row) => ({
			id: row.competition.id,
			name: row.competition.name,
			scope: row.competition.scope as CompetitionScope,
			discipline: row.competition.discipline as Discipline | null,
			level: row.competition.level,
			classGroup: row.competition.classGroup as ClassGroup | null,
			seasonId: row.competition.seasonId,
			season: row.season,
			archived: row.competition.archivedAt !== null,
			matches: counts.get(row.competition.id) ?? 0
		}));
}

/** Live competitions, archived ones included, newest season first. */
export function listCompetitions(db: AppDatabase, seasonId?: string): CompetitionRow[] {
	return rows(db, undefined, seasonId);
}

export function getCompetition(db: AppDatabase, id: string): CompetitionRow | null {
	return rows(db, id)[0] ?? null;
}

/** The levels already in use, as suggestions. */
export function levelSuggestions(db: AppDatabase): string[] {
	const levels = db
		.select({ level: competition.level })
		.from(competition)
		.where(isNull(competition.deletedAt))
		.all()
		.flatMap((row) => (row.level ? [row.level] : []));
	return [...new Set(levels)].sort((a, b) => a.localeCompare(b, 'nl'));
}

/** A matching record of a live season, and no other local competition of that name in it. */
function checkPlace(db: Database, seasonId: string, name: string, ownId?: string): void {
	if (!liveSeason(db, seasonId)) throw new ManageError('season', 'choice');
	const wanted = normalizeName(name);
	const duplicate = db
		.select({ name: competition.name })
		.from(competition)
		.where(
			and(
				eq(competition.seasonId, seasonId),
				ne(competition.scope, 'international'),
				isNull(competition.deletedAt),
				ownId ? ne(competition.id, ownId) : undefined
			)
		)
		.all()
		.some((row) => normalizeName(row.name) === wanted);
	if (duplicate) throw new ManageError('name', 'duplicate_name');
}

export function createCompetition(context: ManageContext, input: CompetitionInput): string {
	return change(context, (tx, at) => {
		checkPlace(tx, input.season, input.name);
		const now = at.toISOString();
		const { id } = tx
			.insert(competition)
			.values({
				name: input.name,
				scope: input.scope,
				seasonId: input.season,
				discipline: input.discipline,
				level: input.level,
				classGroup: input.classGroup,
				createdAt: now,
				updatedAt: now
			})
			.returning({ id: competition.id })
			.get();
		auditChange(tx, context, at, AUDIT_ACTIONS.competitionCreated, 'competition', id);
		return id;
	});
}

function load(tx: DbTransaction, id: string) {
	const row = tx
		.select()
		.from(competition)
		.where(and(eq(competition.id, id), isNull(competition.deletedAt)))
		.get();
	if (!row) throw new ManageError('_form', 'not_found');
	return row;
}

/**
 * Does a match (deleted ones included), a tournament grade or note, or a tournament (deleted ones
 * included) refer to it?
 */
function isUsed(tx: DbTransaction, id: string): boolean {
	return !!(
		tx.select({ id: match.id }).from(match).where(eq(match.competitionId, id)).get() ??
		tx
			.select({ id: tournamentGrade.id })
			.from(tournamentGrade)
			.where(eq(tournamentGrade.competitionId, id))
			.get() ??
		tx
			.select({ id: tournamentNote.id })
			.from(tournamentNote)
			.where(eq(tournamentNote.competitionId, id))
			.get() ??
		tx.select({ id: tournament.id }).from(tournament).where(eq(tournament.competitionId, id)).get()
	);
}

/**
 * Changes a competition. Name, season and scope are given for a local competition only: the Excel
 * import finds a tournament by its name, so those of a tournament stay as they are. A competition
 * that matches refer to stays in its season. Saving the stored values writes nothing.
 */
export function updateCompetition(
	context: ManageContext,
	id: string,
	input: CompetitionDetails | CompetitionInput
): void {
	change(context, (tx, at) => {
		const current = load(tx, id);
		const wanted: Partial<typeof competition.$inferInsert> = {
			discipline: input.discipline,
			level: input.level,
			classGroup: input.classGroup
		};
		if (current.scope !== 'international') {
			if (!('name' in input)) throw new ManageError('_form', 'invalid');
			const moved = input.season !== current.seasonId;
			if (moved && isUsed(tx, id)) throw new ManageError('season', 'season_used');
			// Imports can have left two of one name: only a new name or season is checked.
			if (moved || normalizeName(input.name) !== normalizeName(current.name)) {
				checkPlace(tx, input.season, input.name, id);
			}
			Object.assign(wanted, { name: input.name, seasonId: input.season, scope: input.scope });
		}
		const same = Object.entries(wanted).every(
			([key, value]) => (current as Record<string, unknown>)[key] === value
		);
		if (same) return;
		tx.update(competition)
			.set({ ...wanted, updatedAt: at.toISOString() })
			.where(eq(competition.id, id))
			.run();
		auditChange(tx, context, at, AUDIT_ACTIONS.competitionUpdated, 'competition', id);
	});
}

export function setCompetitionArchived(
	context: ManageContext,
	id: string,
	archived: boolean
): void {
	change(context, (tx, at) => {
		if ((load(tx, id).archivedAt !== null) === archived) return;
		const now = at.toISOString();
		tx.update(competition)
			.set({ archivedAt: archived ? now : null, updatedAt: now })
			.where(eq(competition.id, id))
			.run();
		auditChange(
			tx,
			context,
			at,
			archived ? AUDIT_ACTIONS.competitionArchived : AUDIT_ACTIONS.competitionUnarchived,
			'competition',
			id
		);
	});
}
