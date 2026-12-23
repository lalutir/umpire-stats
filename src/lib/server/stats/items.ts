// Statistic 7: the average of every form item per grade source, on the 10 scale.

import { FEEDBACK_SOURCES, type FeedbackSource } from '../../feedback-items';
import { STAT_ITEMS, type StatItem } from '../../stats-query';
import { coverage, meanPerMatch } from './common';
import { has, itemValues } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export interface ItemRow {
	item: StatItem;
	sources: Record<FeedbackSource, Mean>;
}

export function itemStats(facts: readonly MatchFact[]): {
	/** Only the items with a score, in form order. */
	rows: ItemRow[];
	coverage: Coverage;
} {
	const rows = STAT_ITEMS.map((item) => ({
		item,
		sources: Object.fromEntries(
			FEEDBACK_SOURCES.map((source) => [
				source,
				meanPerMatch(facts, (fact) =>
					fact.grades.flatMap((grade) => {
						const value = grade.source === source ? itemValues(grade)[item] : undefined;
						return value === undefined ? [] : [value];
					})
				)
			])
		) as Record<FeedbackSource, Mean>
	})).filter((row) => Object.values(row.sources).some((mean) => mean.n > 0));
	return { rows, coverage: coverage(facts, (fact) => has(fact, 'items')) };
}
