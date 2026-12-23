// Statistic 10: the first match at each class level (age or gender group and level), how many
// matches there were per season, and the average grade.

import { classGroup, compareClassGroups, levelKey, levelLabel } from './class-level';
import { byName, coverage, inDateOrder, labelledGroups, overallMean, seasonGroups } from './common';
import { has } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export interface LevelRow {
	group: string;
	/** Level key and label; 'unknown' for the matches without a level. */
	level: string;
	label: string;
	count: number;
	average: Mean;
	firstDate: string | null;
	firstId: string | null;
}

export interface LevelSeasonRow {
	seasonId: string;
	season: string;
	group: string;
	level: string;
	label: string;
	count: number;
}

/** By class group, then level. */
function levelGroups(facts: readonly MatchFact[]) {
	return labelledGroups(
		facts,
		(fact) => `${classGroup(fact)} ${levelKey(fact)}`,
		(fact) => levelLabel(fact) ?? 'unknown'
	)
		.map(({ label, matches }) => ({
			group: classGroup(matches[0]),
			level: levelKey(matches[0]),
			label,
			matches
		}))
		.sort((a, b) => compareClassGroups(a.group, b.group) || byName(a.label, b.label));
}

export function progressionStats(facts: readonly MatchFact[]): {
	rows: LevelRow[];
	/** Newest season first. */
	seasons: LevelSeasonRow[];
	coverage: Coverage;
} {
	const rows = levelGroups(facts).map(({ matches, ...group }) => {
		const first = inDateOrder(matches)[0];
		return {
			...group,
			count: matches.length,
			average: overallMean(matches),
			firstDate: first?.date ?? null,
			firstId: first?.id ?? null
		};
	});
	const seasons = seasonGroups(facts).flatMap((season) =>
		levelGroups(season.matches).map(({ matches, ...group }) => ({
			...group,
			seasonId: season.key,
			season: season.label,
			count: matches.length
		}))
	);
	return { rows, seasons, coverage: coverage(facts, (fact) => has(fact, 'comp')) };
}
