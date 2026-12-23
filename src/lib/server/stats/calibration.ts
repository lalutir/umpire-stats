// Statistic 9: how the self grade compares with what others gave, on the matches that have both.
// A positive gap means the owner rates themself higher.

import { PAIR_SOURCES, STAT_ITEMS, type PairSource, type StatItem } from '../../stats-query';
import { coverage, mean } from './common';
import { gradeOf, has, itemValues } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export interface CalibrationRow {
	source: PairSource;
	/** Mean of self minus this source; `n` is the matches with both. */
	gap: Mean;
	items: { item: StatItem; gap: Mean }[];
}

export function calibrationStats(facts: readonly MatchFact[]): {
	rows: CalibrationRow[];
	coverage: Coverage;
} {
	const rows = PAIR_SOURCES.map((source) => {
		const pairs = facts.flatMap((fact) => {
			const self = gradeOf(fact, 'self');
			const other = gradeOf(fact, source);
			return self && other ? [{ self, other }] : [];
		});
		const scored = pairs.map(({ self, other }) => ({
			self: itemValues(self),
			other: itemValues(other)
		}));
		return {
			source,
			gap: mean(pairs.map(({ self, other }) => self.score10 - other.score10)),
			items: STAT_ITEMS.map((item) => ({
				item,
				gap: mean(
					scored.flatMap(({ self, other }) => {
						const mine = self[item];
						const theirs = other[item];
						return mine === undefined || theirs === undefined ? [] : [mine - theirs];
					})
				)
			})).filter((entry) => entry.gap.n > 0)
		};
	}).filter((row) => row.gap.n > 0);
	return { rows, coverage: coverage(facts, (fact) => has(fact, 'calibration')) };
}
