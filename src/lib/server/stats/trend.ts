// Statistic 8: the grades of each source over time, with a rolling average and a marker where the
// feedback form changed from a 1 to 3 to a 1 to 5 scale.

import { GRADE_SOURCES, type GradeSource } from '../../enums';
import { coverage, inDateOrder, mean, seasonGroups } from './common';
import { gradeOf, has } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

/** The rolling average covers this many graded matches. */
export const ROLLING = 5;

export interface TrendPoint {
	matchId: string;
	date: string;
	score10: number;
	/** Mean of this grade and the ones before it, at most `ROLLING`. */
	rolling: number;
}

export interface TrendSeries {
	source: GradeSource;
	/** Oldest first. */
	points: TrendPoint[];
	/** Newest season first. */
	seasons: { key: string; label: string; average: Mean }[];
	/** The first grade on a 1 to 5 form after one on a 1 to 3 form; null when the scale never changed. */
	change: { matchId: string; date: string } | null;
}

export function trendStats(facts: readonly MatchFact[]): {
	series: TrendSeries[];
	coverage: Coverage;
} {
	const dated = inDateOrder(facts);
	const series = GRADE_SOURCES.flatMap((source): TrendSeries[] => {
		const graded = dated.flatMap((fact) => {
			const grade = gradeOf(fact, source);
			return grade ? [{ fact, grade }] : [];
		});
		if (graded.length === 0) return [];
		const points = graded.map(({ fact, grade }, index) => ({
			matchId: fact.id,
			date: fact.date,
			score10: grade.score10,
			rolling: mean(
				graded.slice(Math.max(0, index - ROLLING + 1), index + 1).map((g) => g.grade.score10)
			).value!
		}));
		const firstOld = graded.findIndex((g) => g.grade.formVersion === 'v1_1to3');
		const first =
			firstOld < 0
				? undefined
				: graded.slice(firstOld + 1).find((g) => g.grade.formVersion === 'v2_1to5');
		return [
			{
				source,
				points,
				seasons: seasonGroups(graded.map((g) => g.fact)).map(({ key, label, matches }) => ({
					key,
					label,
					average: mean(matches.map((fact) => gradeOf(fact, source)!.score10))
				})),
				change: first ? { matchId: first.fact.id, date: first.fact.date! } : null
			}
		];
	});
	return { series, coverage: coverage(facts, (fact) => has(fact, 'trend')) };
}
