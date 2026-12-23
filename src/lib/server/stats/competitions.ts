// Statistic 5: matches per competition (never the poule), per age or gender group and per level.

import { UNKNOWN } from '../../stats-query';
import { classGroup, competitionKey, competitionLabel, levelKey, levelLabel } from './class-level';
import { coverage, labelledGroups, rankByCount, type Ranked } from './common';
import { has } from './filters';
import type { Coverage, MatchFact } from './types';

export interface CountRow extends Ranked {
	key: string;
	/** 'unknown' for the matches without a label. */
	label: string;
	count: number;
}

function count(
	facts: readonly MatchFact[],
	key: (fact: MatchFact) => string,
	label: (fact: MatchFact) => string
): CountRow[] {
	const rows = labelledGroups(facts, key, label).map(({ matches, ...group }) => ({
		...group,
		count: matches.length
	}));
	return rankByCount(rows, (row) => row.label);
}

export function competitionStats(facts: readonly MatchFact[]): {
	competitions: CountRow[];
	groups: CountRow[];
	levels: CountRow[];
	coverage: Coverage;
} {
	return {
		competitions: count(facts, competitionKey, (fact) => competitionLabel(fact) ?? UNKNOWN),
		groups: count(facts, classGroup, classGroup),
		levels: count(facts, levelKey, (fact) => levelLabel(fact) ?? UNKNOWN),
		coverage: coverage(facts, (fact) => has(fact, 'comp'))
	};
}
