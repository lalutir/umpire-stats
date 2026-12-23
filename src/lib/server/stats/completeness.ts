// Statistic 20: which of the five feedback forms each match has, how often each source responded,
// and what is still to be filled in. International matches are graded per tournament, so they are
// never counted as missing a form of their own.

import { FEEDBACK_SOURCES, type FeedbackSource } from '../../feedback-items';
import { inDateOrder, matchName } from './common';
import { gradeOf, isMissing } from './filters';
import type { MatchFact } from './types';

export interface FormRow {
	matchId: string;
	date: string | null;
	match: string | null;
	present: Record<FeedbackSource, boolean>;
	count: number;
}

export function completenessStats(facts: readonly MatchFact[]): {
	/** The matches a form is expected for: the national ones. */
	due: number;
	sources: { source: FeedbackSource; present: number; missing: number }[];
	/** Newest first, matches without a date last. */
	matches: FormRow[];
	todo: { cards: number; teams: number; colleague: number };
} {
	const due = facts.filter((fact) => fact.scope === 'national');
	const newest = [...inDateOrder(due).reverse(), ...due.filter((fact) => fact.date === null)];
	const missing = (what: 'cards' | 'teams' | 'colleague') =>
		facts.filter((fact) => isMissing(fact, what)).length;
	return {
		due: due.length,
		sources: FEEDBACK_SOURCES.map((source) => {
			const present = due.filter((fact) => gradeOf(fact, source)).length;
			return { source, present, missing: due.length - present };
		}),
		matches: newest.map((fact) => {
			const present = Object.fromEntries(
				FEEDBACK_SOURCES.map((source) => [source, !!gradeOf(fact, source)])
			) as Record<FeedbackSource, boolean>;
			return {
				matchId: fact.id,
				date: fact.date,
				match: matchName(fact),
				present,
				count: Object.values(present).filter(Boolean).length
			};
		}),
		todo: { cards: missing('cards'), teams: missing('teams'), colleague: missing('colleague') }
	};
}
