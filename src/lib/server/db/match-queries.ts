// Match repository, the read side. Soft deleted rows are left out unless the caller passes
// includeDeleted. A grade of a soft deleted match counts as deleted too, so statistics never see it.

import { and, asc, count, desc, eq } from 'drizzle-orm';
import type { MatchScope } from '../../enums';
import { overallGrade } from '../../overall-grade';
import type { AppDatabase } from './client';
import type { GradeRow, MatchRow } from './matches';
import { match, matchGrade } from './schema';
import { visible, type ReadOptions } from './soft-delete';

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
export function listGrades(
	db: AppDatabase,
	matchId: string,
	options: ReadOptions = {}
): GradeRow[] {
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
