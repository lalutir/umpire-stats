// Small helpers shared by the statistics.

import type { GradeSource } from '../../enums';
import { overallGrade } from '../../overall-grade';
import { classGroup, compareClassGroups } from './class-level';
import type { Coverage, MatchFact, Mean } from './types';

export function mean(values: readonly number[]): Mean {
	const n = values.length;
	return { value: n === 0 ? null : values.reduce((sum, value) => sum + value, 0) / n, n };
}

/** Mean of the overall grade of each match that has a grade. */
export function overallMean(facts: readonly MatchFact[]): Mean {
	return mean(
		facts
			.map((fact) => overallGrade(fact.grades.map((grade) => grade.score10)))
			.filter((grade) => grade !== null)
	);
}

/** Mean of the grades of one source. */
export function sourceMean(facts: readonly MatchFact[], source: GradeSource): Mean {
	return mean(
		facts.flatMap((fact) =>
			fact.grades.filter((grade) => grade.source === source).map((grade) => grade.score10)
		)
	);
}

export function coverage(facts: readonly MatchFact[], has: (fact: MatchFact) => boolean): Coverage {
	return { covered: facts.filter(has).length, total: facts.length };
}

export interface Ranked {
	/** 1, 2, 2, 4: equal counts share a rank. */
	rank: number;
	tied: boolean;
}

export const byName = (a: string, b: string) => a.localeCompare(b, 'nl', { sensitivity: 'base' });

/** Highest count first, equal counts by name, with the shared ranks. */
export function rankByCount<T extends { count: number }>(
	rows: readonly T[],
	name: (row: T) => string
): (T & Ranked)[] {
	const sorted = [...rows].sort((a, b) => b.count - a.count || byName(name(a), name(b)));
	return sorted.map((row) => ({
		...row,
		rank: 1 + sorted.findIndex((other) => other.count === row.count),
		tied: sorted.filter((other) => other.count === row.count).length > 1
	}));
}

/** The latest dated match, or nulls when none has a date. */
export function lastOf(facts: readonly MatchFact[]): {
	lastDate: string | null;
	lastId: string | null;
} {
	let last: MatchFact | null = null;
	for (const fact of facts) {
		if (fact.date === null) continue;
		if (!last || fact.date > last.date! || (fact.date === last.date && fact.id > last.id)) {
			last = fact;
		}
	}
	return { lastDate: last?.date ?? null, lastId: last?.id ?? null };
}

/** Groups in order of first appearance. */
export function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const name = key(item);
		const group = groups.get(name);
		if (group) group.push(item);
		else groups.set(name, [item]);
	}
	return groups;
}

/** The matches of one group, with the key and label of its row. */
export function labelledGroups(
	facts: readonly MatchFact[],
	key: (fact: MatchFact) => string,
	label: (fact: MatchFact) => string
) {
	return [...groupBy(facts, key)].map(([name, matches]) => ({
		key: name,
		label: label(matches[0]),
		matches
	}));
}

/** Newest season first. */
export function seasonGroups(facts: readonly MatchFact[]) {
	return labelledGroups(
		facts,
		(fact) => fact.seasonId,
		(fact) => fact.season
	).sort((a, b) => b.label.localeCompare(a.label));
}

export function classGroups(facts: readonly MatchFact[]) {
	return labelledGroups(facts, classGroup, classGroup).sort((a, b) =>
		compareClassGroups(a.key, b.key)
	);
}

/**
 * The mean over matches of the mean of the values each match holds, so `n` counts matches, which is
 * what the list behind the number shows. A match without values is left out.
 */
export function meanPerMatch(
	facts: readonly MatchFact[],
	values: (fact: MatchFact) => number[]
): Mean {
	return mean(
		facts.flatMap((fact) => {
			const value = mean(values(fact)).value;
			return value === null ? [] : [value];
		})
	);
}

/** The matches with a date, oldest first; matches of one day in id order. */
export function inDateOrder(facts: readonly MatchFact[]): (MatchFact & { date: string })[] {
	return facts
		.filter((fact): fact is MatchFact & { date: string } => fact.date !== null)
		.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** Newest first, matches without a date last; matches of one day in reverse id order. */
export const newestFirst = (a: MatchFact, b: MatchFact) =>
	(b.date ?? '').localeCompare(a.date ?? '') || b.id.localeCompare(a.id);

/** 'Home - Away', or what else is known; null without a team or competition. */
export function matchName(fact: MatchFact): string | null {
	const teams = [fact.home?.name, fact.away?.name].filter(Boolean).join(' - ');
	return teams || fact.competitionName || fact.classLabel;
}
