// Statistic 18: how often each umpire coach observed, the grade they gave and the gap with the self
// grade. No ranking of people beyond these counts and grades.

import { UNKNOWN } from '../../stats-query';
import { coverage, labelledGroups, mean, rankByCount, sourceMean, type Ranked } from './common';
import { coachKey, gradeOf, has } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export interface CoachRow extends Ranked {
	/** Normalised name, or 'unknown' for a coach grade without an author. */
	key: string;
	name: string;
	count: number;
	average: Mean;
	/** Self minus coach, over the matches with both. */
	gap: Mean;
}

export function coachStats(facts: readonly MatchFact[]): {
	rows: CoachRow[];
	coverage: Coverage;
} {
	const observed = facts.filter((fact) => has(fact, 'coach'));
	const rows = labelledGroups(
		observed,
		(fact) => coachKey(gradeOf(fact, 'coach')!),
		(fact) => gradeOf(fact, 'coach')!.author?.trim() || UNKNOWN
	).map(({ key, label, matches }) => ({
		key,
		name: label,
		count: matches.length,
		average: sourceMean(matches, 'coach'),
		gap: mean(
			matches.flatMap((fact) => {
				const self = gradeOf(fact, 'self');
				return self ? [self.score10 - gradeOf(fact, 'coach')!.score10] : [];
			})
		)
	}));
	return {
		rows: rankByCount(rows, (row) => row.name),
		coverage: coverage(facts, (fact) => has(fact, 'coach'))
	};
}
