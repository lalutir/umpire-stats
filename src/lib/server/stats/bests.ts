// Statistic 11: personal bests. Highest and lowest overall grade, best and weakest form item, the
// longest run of matches at the expected level, and every 50th match.

import { STAT_ITEMS, type StatItem } from '../../stats-query';
import { coverage, inDateOrder, meanPerMatch } from './common';
import { has, itemValues, overallKey, overallOf, runKey } from './filters';
import type { Coverage, GradeFact, MatchFact, Mean } from './types';

export const MILESTONE = 50;

/** 3 of 5 and 2 of 3 are both at least this on the 10 scale, and so is the grade without items. */
const EXPECTED = 6;
/** Keeps a float just under a round number from missing the bar. */
const SAME = 1e-9;

export interface Extreme {
	value: number;
	/** The overall grade as the drill-down compares it. */
	key: string;
	count: number;
}

export interface ItemMean {
	item: StatItem;
	average: Mean;
}

export interface Run {
	length: number;
	fromDate: string;
	toDate: string;
	/** Drill-down bounds, 'date~id'. */
	from: string;
	to: string;
}

function atLevel(grade: GradeFact): boolean {
	const items = Object.values(itemValues(grade));
	const values = items.length > 0 ? items : [grade.score10];
	return values.every((value) => value >= EXPECTED - SAME);
}

/** The longest runs of consecutive dated matches with every grade at level; ties all listed. */
function longestRuns(facts: readonly MatchFact[]): Run[] {
	const runs: (MatchFact & { date: string })[][] = [[]];
	for (const fact of inDateOrder(facts)) {
		// A match without a grade says nothing, so it breaks the run.
		if (fact.grades.length > 0 && fact.grades.every(atLevel)) runs[runs.length - 1].push(fact);
		else runs.push([]);
	}
	const length = Math.max(...runs.map((run) => run.length));
	if (length === 0) return [];
	return runs
		.filter((run) => run.length === length)
		.map((run) => ({
			length,
			fromDate: run[0].date,
			toDate: run[run.length - 1].date,
			from: runKey(run[0]),
			to: runKey(run[run.length - 1])
		}));
}

export function bestsStats(facts: readonly MatchFact[]): {
	highest: Extreme | null;
	lowest: Extreme | null;
	/** Ties are all listed; empty without item scores. */
	bestItems: ItemMean[];
	weakestItems: ItemMean[];
	runs: Run[];
	milestones: { number: number; matchId: string; date: string }[];
	/** Matches with a date: the others cannot be put in order. */
	coverage: Coverage;
} {
	const overalls = facts.map(overallOf).filter((value) => value !== null);
	const extreme = (pick: (...values: number[]) => number): Extreme | null => {
		if (overalls.length === 0) return null;
		const value = pick(...overalls);
		const key = overallKey(value);
		return { value, key, count: overalls.filter((other) => overallKey(other) === key).length };
	};
	const items = STAT_ITEMS.map((item) => ({
		item,
		average: meanPerMatch(facts, (fact) =>
			fact.grades.flatMap((grade) => itemValues(grade)[item] ?? [])
		)
	})).filter((entry) => entry.average.n > 0 && entry.item !== 'algeheel_beeld');
	const itemsAt = (pick: (...values: number[]) => number) => {
		const value = pick(...items.map((entry) => entry.average.value!));
		return items.filter((entry) => Math.abs(entry.average.value! - value) < SAME);
	};
	return {
		highest: extreme(Math.max),
		lowest: extreme(Math.min),
		bestItems: itemsAt(Math.max),
		weakestItems: itemsAt(Math.min),
		runs: longestRuns(facts),
		milestones: inDateOrder(facts)
			.map((fact, index) => ({ number: index + 1, matchId: fact.id, date: fact.date }))
			.filter((entry) => entry.number % MILESTONE === 0),
		coverage: coverage(facts, (fact) => has(fact, 'date'))
	};
}
