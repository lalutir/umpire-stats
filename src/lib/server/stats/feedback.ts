// Statistic 12: every written tip and top in one list, newest first, with its match.

import type { GradeSource } from '../../enums';
import type { FeedbackSource } from '../../feedback-items';
import { coverage, matchName, newestFirst } from './common';
import { has, noteMatches } from './filters';
import type { Coverage, MatchFact } from './types';

export interface FeedbackEntry {
	matchId: string;
	date: string | null;
	match: string | null;
	competition: string | null;
	source: GradeSource;
	author: string | null;
	note: string;
}

export function feedbackStats(
	facts: readonly MatchFact[],
	search: { q?: string; source?: FeedbackSource } = {}
): {
	/** Newest first, matches without a date last. */
	entries: FeedbackEntry[];
	/** The number of matches those entries belong to. */
	matches: number;
	coverage: Coverage;
} {
	const entries = [...facts].sort(newestFirst).flatMap((fact) =>
		fact.grades
			.filter((grade) => noteMatches(grade, search.q, search.source))
			.sort((a, b) => a.source.localeCompare(b.source))
			.map((grade) => ({
				matchId: fact.id,
				date: fact.date,
				match: matchName(fact),
				competition: fact.competitionName ?? fact.classLabel,
				source: grade.source,
				author: grade.author ?? null,
				note: grade.note!.trim()
			}))
	);
	return {
		entries,
		matches: new Set(entries.map((entry) => entry.matchId)).size,
		coverage: coverage(facts, (fact) => has(fact, 'note'))
	};
}
