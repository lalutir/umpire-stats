// Statistic 22: the rounds umpired per season and per cup or championship. Only matches with a round
// count; the coverage line says how many have one.

import { normalizeName } from '../../names';
import { competitionKey, competitionLabel } from './class-level';
import { byName, coverage, groupBy, inDateOrder, seasonGroups } from './common';
import { has } from './filters';
import type { Coverage, MatchFact } from './types';

export interface RoundRow {
	/** Unique over season, competition and round. */
	key: string;
	seasonId: string;
	season: string;
	/** The `comp` key of the drill-down; 'unknown' without a competition. */
	competitionKey: string;
	competition: string | null;
	/** The `round` key of the drill-down. */
	roundKey: string;
	round: string;
	count: number;
}

/**
 * Newest season first, competitions by name, and the rounds of a competition in the order they were
 * first played (rounds without a date last, by name).
 */
export function roundStats(facts: readonly MatchFact[]): {
	rounds: RoundRow[];
	coverage: Coverage;
} {
	const rounds = seasonGroups(facts.filter((fact) => has(fact, 'round'))).flatMap((season) => {
		const competitions = [...groupBy(season.matches, competitionKey)].sort((a, b) =>
			byName(competitionLabel(a[1][0]) ?? '', competitionLabel(b[1][0]) ?? '')
		);
		return competitions.flatMap(([key, matches]) =>
			[...groupBy(matches, (fact) => normalizeName(fact.round!))]
				.map(([roundKey, played]) => ({
					row: {
						key: JSON.stringify([season.key, key, roundKey]),
						seasonId: season.key,
						season: season.label,
						competitionKey: key,
						competition: competitionLabel(played[0]),
						roundKey,
						round: played[0].round!,
						count: played.length
					},
					first: inDateOrder(played)[0]?.date ?? '9999'
				}))
				.sort((a, b) => a.first.localeCompare(b.first) || byName(a.row.round, b.row.round))
				.map(({ row }) => row)
		);
	});
	return { rounds, coverage: coverage(facts, (fact) => has(fact, 'round')) };
}
