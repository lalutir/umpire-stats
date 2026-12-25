// Match repository, the read side. Soft deleted rows are left out unless the caller passes
// includeDeleted. A grade of a soft deleted match counts as deleted too, so statistics never see it.

import { and, asc, count, desc, eq, or, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { MatchScope, RevisionReason } from '../../enums';
import { overallGrade } from '../../overall-grade';
import type { AppDatabase } from './client';
import type { GradeRow, MatchRow, NoteRow } from './matches';
import type { Database, MatchSnapshot } from './revisions';
import { match, matchGrade, matchNote, matchRevision, team } from './schema';
import { notDeleted, visible, type ReadOptions } from './soft-delete';

export interface MatchFilter extends ReadOptions {
	seasonId?: string;
	scope?: MatchScope;
}

export interface MatchWithGrades {
	match: MatchRow;
	grades: GradeRow[];
}

/** One grade with the fields of its match that statistics group by. */
export interface StatisticsGrade {
	matchId: string;
	seasonId: string;
	scope: MatchRow['scope'];
	discipline: MatchRow['discipline'];
	source: GradeRow['source'];
	score10: number;
}

function matchWhere(filter: MatchFilter) {
	return and(
		visible(match, filter),
		filter.seasonId ? eq(match.seasonId, filter.seasonId) : undefined,
		filter.scope ? eq(match.scope, filter.scope) : undefined
	);
}

export function getMatch(db: AppDatabase, id: string, options: ReadOptions = {}): MatchRow | null {
	return (
		db
			.select()
			.from(match)
			.where(and(eq(match.id, id), visible(match, options)))
			.get() ?? null
	);
}

/** Newest first, matches without a date last. */
export function listMatches(db: AppDatabase, filter: MatchFilter = {}): MatchRow[] {
	return db
		.select()
		.from(match)
		.where(matchWhere(filter))
		.orderBy(desc(match.matchDate), asc(match.seqInSeason), asc(match.createdAt), asc(match.id))
		.all();
}

export function countMatches(db: AppDatabase, filter: MatchFilter = {}): number {
	return db.select({ total: count() }).from(match).where(matchWhere(filter)).get()?.total ?? 0;
}

/** Grades of one match; empty when the match is soft deleted (unless includeDeleted). */
export function listGrades(db: Database, matchId: string, options: ReadOptions = {}): GradeRow[] {
	return db
		.select({ grade: matchGrade })
		.from(matchGrade)
		.innerJoin(match, eq(match.id, matchGrade.matchId))
		.where(
			and(eq(matchGrade.matchId, matchId), visible(matchGrade, options), visible(match, options))
		)
		.orderBy(asc(matchGrade.source), asc(matchGrade.createdAt), asc(matchGrade.id))
		.all()
		.map((row) => row.grade);
}

/** Feedback notes of one match, cleared ones (empty body) included; hidden like the grades. */
export function listNotes(db: Database, matchId: string, options: ReadOptions = {}): NoteRow[] {
	return db
		.select({ note: matchNote })
		.from(matchNote)
		.innerJoin(match, eq(match.id, matchNote.matchId))
		.where(
			and(eq(matchNote.matchId, matchId), visible(matchNote, options), visible(match, options))
		)
		.orderBy(asc(matchNote.source), asc(matchNote.createdAt), asc(matchNote.id))
		.all()
		.map((row) => row.note);
}

export function getMatchWithGrades(
	db: AppDatabase,
	id: string,
	options: ReadOptions = {}
): MatchWithGrades | null {
	const row = getMatch(db, id, options);
	return row ? { match: row, grades: listGrades(db, id, options) } : null;
}

/** Mean of the grades present for a match, null when there are none (never 0). */
export function matchOverallGrade(
	db: AppDatabase,
	matchId: string,
	options: ReadOptions = {}
): number | null {
	return overallGrade(listGrades(db, matchId, options).map((grade) => grade.score10));
}

/**
 * Every live grade of every live match, for the statistics step. Grades of soft deleted matches
 * and soft deleted grades are never returned.
 */
export function listGradesForStatistics(
	db: AppDatabase,
	filter: Pick<MatchFilter, 'seasonId' | 'scope'> = {}
): StatisticsGrade[] {
	return db
		.select({
			matchId: matchGrade.matchId,
			seasonId: match.seasonId,
			scope: match.scope,
			discipline: match.discipline,
			source: matchGrade.source,
			score10: matchGrade.score10
		})
		.from(matchGrade)
		.innerJoin(match, eq(match.id, matchGrade.matchId))
		.where(
			and(
				visible(matchGrade),
				visible(match),
				filter.seasonId ? eq(match.seasonId, filter.seasonId) : undefined,
				filter.scope ? eq(match.scope, filter.scope) : undefined
			)
		)
		.orderBy(asc(match.seasonId), asc(matchGrade.matchId), asc(matchGrade.source))
		.all();
}

/** A played match whose card counts are not all known: what the "cards missing" worklist lists. */
export interface CardsMissingItem {
	match: MatchRow;
	homeName: string | null;
	awayName: string | null;
}

function cardsMissingWhere() {
	return and(
		notDeleted(match),
		eq(match.status, 'played'),
		or(isNull(match.cardsGreen), isNull(match.cardsYellow), isNull(match.cardsRed))
	);
}

export function countCardsMissing(db: AppDatabase): number {
	return db.select({ total: count() }).from(match).where(cardsMissingWhere()).get()?.total ?? 0;
}

/**
 * Newest first. An unknown count (NULL) is not zero: the importer leaves cards NULL because the
 * feedback PDFs do not contain them, and only the owner can say what they were.
 */
export function listCardsMissing(db: AppDatabase, limit = 25, offset = 0): CardsMissingItem[] {
	const home = alias(team, 'home_team');
	const away = alias(team, 'away_team');
	return db
		.select({ match, homeName: home.name, awayName: away.name })
		.from(match)
		.leftJoin(home, eq(home.id, match.homeTeamId))
		.leftJoin(away, eq(away.id, match.awayTeamId))
		.where(cardsMissingWhere())
		.orderBy(desc(match.kickoffAt), desc(match.matchDate), asc(match.seqInSeason), asc(match.id))
		.limit(limit)
		.offset(offset)
		.all();
}

/** One stored version of a match. */
export interface Revision {
	revisionNo: number;
	createdAt: string;
	reason: RevisionReason;
	snapshot: MatchSnapshot;
}

/** Every revision of a match, newest first. Also for a soft deleted match. */
export function listRevisions(db: AppDatabase, matchId: string): Revision[] {
	return db
		.select()
		.from(matchRevision)
		.where(eq(matchRevision.matchId, matchId))
		.orderBy(desc(matchRevision.revisionNo))
		.all()
		.map((row) => ({
			revisionNo: row.revisionNo,
			createdAt: row.createdAt,
			reason: row.reason as RevisionReason,
			snapshot: JSON.parse(row.snapshotJson) as MatchSnapshot
		}));
}
