// Statistic 19: everything together with one colleague.

import { coverage, matchName, newestFirst, sourceMean } from './common';
import { gradeOf, has, knownCards } from './filters';
import { cardStats, type CardSummary } from './cards';
import type { Coverage, MatchFact, Mean } from './types';

export interface ColleagueMatch {
	matchId: string;
	date: string | null;
	match: string | null;
	/** The owner's grade and the grade the colleague gave. */
	self: number | null;
	given: number | null;
	/** Total cards; null when unknown. */
	cards: number | null;
}

export function colleagueDetail(
	facts: readonly MatchFact[],
	partnerId: string
): {
	count: number;
	self: Mean;
	given: Mean;
	cards: CardSummary;
	/** Newest first, matches without a date last. */
	matches: ColleagueMatch[];
	cardCoverage: Coverage;
} {
	const together = facts.filter((fact) => fact.partner?.id === partnerId);
	const matches = [...together].sort(newestFirst).map((fact) => ({
		matchId: fact.id,
		date: fact.date,
		match: matchName(fact),
		self: gradeOf(fact, 'self')?.score10 ?? null,
		given: gradeOf(fact, 'partner')?.score10 ?? null,
		cards: knownCards(fact)?.total ?? null
	}));
	return {
		count: together.length,
		self: sourceMean(together, 'self'),
		given: sourceMean(together, 'partner'),
		cards: cardStats(together).overall,
		matches,
		cardCoverage: coverage(together, (fact) => has(fact, 'cards'))
	};
}
