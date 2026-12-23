// Statistic 6: matches per colleague. Counts and the grades they gave; no ranking of people beyond
// how often they shared a match.

import {
	coverage,
	groupBy,
	lastOf,
	overallMean,
	rankByCount,
	sourceMean,
	type Ranked
} from './common';
import { has } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export interface ColleagueRow extends Ranked {
	key: string;
	name: string;
	count: number;
	/** Mean of the overall grades of the matches together. */
	average: Mean;
	/** Mean of the grades the colleague gave. */
	given: Mean;
	lastDate: string | null;
	lastId: string | null;
}

export function colleagueStats(facts: readonly MatchFact[]): {
	rows: ColleagueRow[];
	coverage: Coverage;
} {
	const together = facts.filter((fact) => has(fact, 'partner'));
	const rows = [...groupBy(together, (fact) => fact.partner!.id)].map(([key, matches]) => ({
		key,
		name: matches[0].partner!.name,
		count: matches.length,
		average: overallMean(matches),
		given: sourceMean(matches, 'partner'),
		...lastOf(matches)
	}));
	return {
		rows: rankByCount(rows, (row) => row.name),
		coverage: coverage(facts, (fact) => has(fact, 'partner'))
	};
}
