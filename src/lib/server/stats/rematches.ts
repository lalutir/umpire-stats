// Statistic 17: teams umpired three or more times, and the same two teams meeting again.

import { coverage, labelledGroups, rankByCount, type Ranked } from './common';
import { has, pairingOf } from './filters';
import { teamStats } from './teams';
import type { Coverage, MatchFact } from './types';

export const OFTEN = 3;
export const AGAIN = 2;

export interface PairRow extends Ranked {
	/** Team keys, in a fixed order. */
	first: string;
	second: string;
	label: string;
	count: number;
}

export function rematchStats(facts: readonly MatchFact[]): {
	teams: (Ranked & { key: string; name: string; count: number })[];
	pairs: PairRow[];
	teamCoverage: Coverage;
	pairCoverage: Coverage;
} {
	const teams = teamStats(facts);
	const pairs = labelledGroups(
		facts.filter((fact) => has(fact, 'bothteams')),
		(fact) => JSON.stringify(pairingOf(fact)!.map((team) => team.key)),
		(fact) =>
			pairingOf(fact)!
				.map((team) => team.name)
				.join(' - ')
	)
		.filter(({ matches }) => matches.length >= AGAIN)
		.map(({ label, matches }) => {
			const [first, second] = pairingOf(matches[0])!;
			return { first: first.key, second: second.key, label, count: matches.length };
		});
	return {
		// The ranks of the team statistic still hold: only the teams below the bar drop off.
		teams: teams.rows.filter((row) => row.count >= OFTEN),
		pairs: rankByCount(pairs, (row) => row.label),
		teamCoverage: teams.coverage,
		pairCoverage: coverage(facts, (fact) => has(fact, 'bothteams'))
	};
}
