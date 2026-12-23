// Statistic 3: cards, over the matches whose three counts are all known.

import { classGroups, coverage, mean, seasonGroups } from './common';
import { has, knownCards } from './filters';
import type { Coverage, MatchFact } from './types';

export interface CardSummary {
	/** Matches with known cards. */
	known: number;
	green: number;
	yellow: number;
	red: number;
	total: number;
	/** Cards per match; null without a match with known cards. */
	average: number | null;
	max: number | null;
	/** Matches without any card. */
	none: number;
}

export interface CardGroup {
	key: string;
	label: string;
	summary: CardSummary;
}

function summarise(facts: readonly MatchFact[]): CardSummary {
	const cards = facts.map(knownCards).filter((entry) => entry !== null);
	const sum = (key: 'green' | 'yellow' | 'red' | 'total') =>
		cards.reduce((total, entry) => total + entry[key], 0);
	const totals = cards.map((entry) => entry.total);
	return {
		known: cards.length,
		green: sum('green'),
		yellow: sum('yellow'),
		red: sum('red'),
		total: sum('total'),
		average: mean(totals).value,
		max: totals.length === 0 ? null : Math.max(...totals),
		none: totals.filter((total) => total === 0).length
	};
}

export function cardStats(facts: readonly MatchFact[]): {
	overall: CardSummary;
	bySeason: CardGroup[];
	byClass: CardGroup[];
	coverage: Coverage;
} {
	const summarised = (groups: ReturnType<typeof seasonGroups>) =>
		groups.map(({ key, label, matches }) => ({ key, label, summary: summarise(matches) }));
	return {
		overall: summarise(facts),
		bySeason: summarised(seasonGroups(facts)),
		byClass: summarised(classGroups(facts)),
		coverage: coverage(facts, (fact) => has(fact, 'cards'))
	};
}
