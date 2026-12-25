// Statistic 12: every written tip and top in one list, newest first, with its match. The note of an
// international tournament has no match of its own.

import type { GradeSource } from '../../enums';
import type { FeedbackSource } from '../../feedback-items';
import { coverage, matchName, newestFirst } from './common';
import { has, inTournament, noteMatches, textMatches } from './filters';
import { normalizeName } from '../../names';
import type { Coverage, MatchFact, TournamentNoteFact } from './types';

export interface FeedbackEntry {
	key: string;
	/** Null for a tournament note. */
	matchId: string | null;
	date: string | null;
	/** For a tournament note: the tournament and season. */
	match: string | null;
	competition: string | null;
	source: GradeSource | 'tournament';
	author: string | null;
	note: string;
}

/**
 * A tournament note is listed like a tournament grade, when a selected match is of that tournament,
 * and takes the place of its last match. A chosen source leaves it out: it has none.
 */
function tournamentEntries(
	facts: readonly MatchFact[],
	notes: readonly TournamentNoteFact[],
	text?: string
): { date: string; entry: FeedbackEntry }[] {
	return notes.flatMap((note) => {
		const competition = normalizeName(note.competitionName);
		const played = facts.filter((fact) => inTournament(fact, note.seasonId, competition));
		if (played.length === 0 || !textMatches(note.body, text)) return [];
		const date = played.reduce((last, fact) => ((fact.date ?? '') > last ? fact.date! : last), '');
		const entry: FeedbackEntry = {
			key: `${note.seasonId} ${competition}`,
			matchId: null,
			date: null,
			match: `${note.competitionName} ${note.season}`,
			competition: null,
			source: 'tournament',
			author: null,
			note: note.body.trim()
		};
		return [{ date, entry }];
	});
}

export function feedbackStats(
	facts: readonly MatchFact[],
	search: { q?: string; source?: FeedbackSource } = {},
	tournamentNotes: readonly TournamentNoteFact[] = []
): {
	/** Newest first, matches without a date last. */
	entries: FeedbackEntry[];
	/** The number of matches those entries belong to. */
	matches: number;
	coverage: Coverage;
} {
	const fromMatches = [...facts].sort(newestFirst).flatMap((fact) =>
		(fact.notes ?? [])
			.filter((note) => noteMatches(note, search.q, search.source))
			.sort((a, b) => a.source.localeCompare(b.source))
			.map((note) => ({
				date: fact.date ?? '',
				entry: {
					key: `${fact.id} ${note.source}`,
					matchId: fact.id,
					date: fact.date,
					match: matchName(fact),
					competition: fact.competitionName ?? fact.classLabel,
					source: note.source,
					author: note.author,
					note: note.body.trim()
				} satisfies FeedbackEntry
			}))
	);
	const fromTournaments = search.source ? [] : tournamentEntries(facts, tournamentNotes, search.q);
	const entries: FeedbackEntry[] = [...fromMatches, ...fromTournaments]
		// Stable: the order within a match stays.
		.sort((a, b) => b.date.localeCompare(a.date))
		.map((item) => item.entry);
	return {
		entries,
		matches: new Set(fromMatches.map((item) => item.entry.matchId)).size,
		coverage: coverage(facts, (fact) => has(fact, 'note'))
	};
}
