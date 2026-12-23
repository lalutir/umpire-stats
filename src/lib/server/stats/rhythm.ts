// Statistic 16: load and rhythm. Matches per month and season, busy days, weekdays, kick-off hours
// and the days between matches.

import { UNKNOWN } from '../../stats-query';
import { coverage, groupBy, inDateOrder, mean, seasonGroups } from './common';
import { has, kickoffHour, onBusyDays, weekdayOf } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

const DAY_MS = 86_400_000;

export interface Gaps {
	/** Days between consecutive dated matches; 0 on the same day. */
	average: Mean;
	longest: {
		days: number;
		from: { matchId: string; date: string };
		to: { matchId: string; date: string };
	} | null;
}

export function rhythmStats(facts: readonly MatchFact[]): {
	/** Oldest first, 'YYYY-MM'. */
	months: { month: string; count: number }[];
	/** Newest first, split by discipline. */
	seasons: {
		key: string;
		label: string;
		count: number;
		outdoor: number;
		indoor: number;
		unknown: number;
	}[];
	/** The most matches on one day, and every day that had that many. */
	busiest: { count: number; days: string[] };
	/** Days with two or more matches, and the matches on those days. */
	multi: { days: number; matches: number };
	/** 1 (Monday) to 7, only the days with a match. */
	weekdays: { weekday: number; count: number }[];
	hours: { hour: number; count: number }[];
	gaps: Gaps;
	coverage: Coverage;
	kickoffCoverage: Coverage;
} {
	const dated = inDateOrder(facts);
	const counts = <K extends string | number>(keys: K[]) =>
		[...groupBy(keys, String).values()]
			.map((group) => ({ key: group[0], count: group.length }))
			.sort((a, b) => (a.key < b.key ? -1 : 1));
	const days = counts(dated.map((fact) => fact.date));
	const most = Math.max(0, ...days.map((day) => day.count));
	const busy = onBusyDays(dated);
	const gaps = dated.slice(1).map((to, index) => {
		const from = dated[index];
		return {
			days: Math.round((Date.parse(to.date) - Date.parse(from.date)) / DAY_MS),
			from: { matchId: from.id, date: from.date },
			to: { matchId: to.id, date: to.date }
		};
	});
	return {
		months: counts(dated.map((fact) => fact.date.slice(0, 7))).map(({ key, count }) => ({
			month: key,
			count
		})),
		seasons: seasonGroups(facts).map(({ key, label, matches }) => {
			const of = (discipline: string) =>
				matches.filter((fact) => (fact.discipline ?? UNKNOWN) === discipline).length;
			return {
				key,
				label,
				count: matches.length,
				outdoor: of('outdoor'),
				indoor: of('indoor'),
				unknown: of(UNKNOWN)
			};
		}),
		busiest: { count: most, days: days.filter((d) => d.count === most).map((d) => d.key) },
		multi: { days: new Set(busy.map((fact) => fact.date)).size, matches: busy.length },
		weekdays: counts(dated.map((fact) => weekdayOf(fact.date))).map(({ key, count }) => ({
			weekday: key,
			count
		})),
		hours: counts(facts.flatMap((f) => (f.kickoffAt ? [kickoffHour(f.kickoffAt)] : []))).map(
			({ key, count }) => ({ hour: key, count })
		),
		gaps: {
			average: mean(gaps.map((gap) => gap.days)),
			longest: gaps.reduce<Gaps['longest']>(
				(longest, gap) => (!longest || gap.days > longest.days ? gap : longest),
				null
			)
		},
		coverage: coverage(facts, (fact) => has(fact, 'date')),
		kickoffCoverage: coverage(facts, (fact) => has(fact, 'kickoff'))
	};
}
