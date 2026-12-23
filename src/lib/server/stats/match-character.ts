// Statistic 14: goals and match character, and whether lopsided matches get more cards.

import { OUTCOMES, type Outcome } from '../../stats-query';
import { coverage, matchName, mean, newestFirst } from './common';
import { goalDifference, has, knownCards, outcomeOf } from './filters';
import type { Coverage, MatchFact, Mean } from './types';

/** How many of the highest scoring matches are listed. */
export const HIGHEST = 10;

export function matchCharacterStats(facts: readonly MatchFact[]): {
	/** Goals per match over the matches with a score. */
	goals: Mean;
	differences: { diff: number; count: number }[];
	outcomes: { outcome: Outcome; count: number }[];
	highest: {
		matchId: string;
		date: string | null;
		match: string | null;
		score: string;
		goals: number;
	}[];
	/** Cards per match by goal difference, over matches with a score and known cards. */
	cards: { diff: number; average: Mean }[];
	coverage: Coverage;
	cardCoverage: Coverage;
} {
	const scored = facts.filter((fact) => has(fact, 'score'));
	const total = (fact: MatchFact) => fact.homeScore! + fact.awayScore!;
	const differences = [...new Set(scored.map((fact) => goalDifference(fact)!))].sort(
		(a, b) => a - b
	);
	const withDiff = (diff: number) => scored.filter((fact) => goalDifference(fact) === diff);
	return {
		goals: mean(scored.map(total)),
		differences: differences.map((diff) => ({ diff, count: withDiff(diff).length })),
		outcomes: OUTCOMES.map((outcome) => ({
			outcome,
			count: scored.filter((fact) => outcomeOf(fact) === outcome).length
		})),
		highest: [...scored]
			.sort((a, b) => total(b) - total(a) || newestFirst(a, b))
			.slice(0, HIGHEST)
			.map((fact) => ({
				matchId: fact.id,
				date: fact.date,
				match: matchName(fact),
				score: `${fact.homeScore}-${fact.awayScore}`,
				goals: total(fact)
			})),
		cards: differences
			.map((diff) => ({
				diff,
				average: mean(withDiff(diff).flatMap((fact) => knownCards(fact)?.total ?? []))
			}))
			.filter((row) => row.average.n > 0),
		coverage: coverage(facts, (fact) => has(fact, 'score')),
		cardCoverage: coverage(facts, (fact) => has(fact, 'cardscore'))
	};
}
