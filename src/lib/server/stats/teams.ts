// Statistic 1: matches per exact team, or per club.

import type { Side } from '../../stats-query';
import { coverage, lastOf, overallMean, rankByCount, type Ranked } from './common';
import { has, sidesOf } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export interface TeamRow extends Ranked {
	key: string;
	name: string;
	/** Matches, each counted once, also when both sides are of the same club. */
	count: number;
	home: number;
	away: number;
	lastDate: string | null;
	lastId: string | null;
	/** Mean of the overall grades of the matches that have one. */
	average: Mean;
}

export function teamStats(
	facts: readonly MatchFact[],
	byClub = false
): { rows: TeamRow[]; coverage: Coverage } {
	const teams = new Map<string, { name: string; matches: Map<MatchFact, Set<Side>> }>();
	for (const fact of facts) {
		for (const { side, key, name } of sidesOf(fact, byClub)) {
			const team = teams.get(key) ?? { name, matches: new Map<MatchFact, Set<Side>>() };
			teams.set(key, team);
			team.matches.set(fact, (team.matches.get(fact) ?? new Set()).add(side));
		}
	}
	const rows = [...teams].map(([key, { name, matches }]) => {
		const played = [...matches.keys()];
		const sides = [...matches.values()];
		return {
			key,
			name,
			count: played.length,
			home: sides.filter((set) => set.has('home')).length,
			away: sides.filter((set) => set.has('away')).length,
			...lastOf(played),
			average: overallMean(played)
		};
	});
	return {
		rows: rankByCount(rows, (row) => row.name),
		coverage: coverage(facts, (fact) => has(fact, 'teams'))
	};
}
