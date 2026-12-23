// Statistic 13: the grades teams gave, split by whether the grading team won, drew or lost.

import { RESULTS, type Result } from '../../stats-query';
import { coverage, meanPerMatch } from './common';
import { has, teamResults } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

export function teamFeedbackStats(facts: readonly MatchFact[]): {
	rows: { result: Result; average: Mean }[];
	coverage: Coverage;
} {
	return {
		// After a draw both teams drew: their two grades count as one match.
		rows: RESULTS.map((result) => ({
			result,
			average: meanPerMatch(facts, (fact) =>
				teamResults(fact)
					.filter((entry) => entry.result === result)
					.map((entry) => entry.score10)
			)
		})),
		coverage: coverage(facts, (fact) => has(fact, 'teamresult'))
	};
}
