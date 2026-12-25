// The plain data the statistics work on. db/stats-facts.ts loads it; nothing in this folder reads
// the database, so every statistic is a pure function over these.

import type {
	ClassGroup,
	CompetitionScope,
	Discipline,
	FormVersion,
	GradeSource,
	MatchScope,
	TournamentGradeSource
} from '../../enums';

/** One side of a match: a team, or a country in an international match. */
export interface TeamRef {
	key: string;
	name: string;
	clubKey: string;
	clubName: string;
}

/** One live grade of a match, with what its feedback form said when that is stored. */
export interface GradeFact {
	source: GradeSource;
	score10: number;
	formVersion?: FormVersion | null;
	/** The stored item scores as parsed JSON: an object by item code, or an array in form order. */
	itemScores?: unknown;
	author?: string | null;
}

/** One feedback note with text, with or without a grade from its source. */
export interface NoteFact {
	source: GradeSource;
	body: string;
	author: string | null;
}

/** The note of an international tournament and season. */
export interface TournamentNoteFact {
	competitionName: string;
	seasonId: string;
	season: string;
	body: string;
}

/** One live, played match with its live grades. */
export interface MatchFact {
	id: string;
	seasonId: string;
	season: string;
	scope: MatchScope;
	discipline: Discipline | null;
	date: string | null;
	/** ISO 8601 UTC instant. */
	kickoffAt?: string | null;
	venue?: { key: string; name: string } | null;
	hall?: string | null;
	/** Round of a cup or championship, as stored. */
	round?: string | null;
	classLabel: string | null;
	competitionName: string | null;
	/** The competition's scope, else the match's own: what the scope filter looks at. */
	competitionScope?: CompetitionScope;
	/** Set on the competition; they go before what the labels say. */
	competitionLevel?: string | null;
	competitionGroup?: ClassGroup | null;
	category: string | null;
	home: TeamRef | null;
	away: TeamRef | null;
	homeScore: number | null;
	awayScore: number | null;
	cards: { green: number | null; yellow: number | null; red: number | null };
	partner: { id: string; name: string } | null;
	grades: GradeFact[];
	notes?: NoteFact[];
	/** The imported result had a bracketed score. */
	shootout: boolean;
}

/** One live tournament grade. */
export interface TournamentFact {
	competitionName: string;
	seasonId: string;
	season: string;
	source: TournamentGradeSource;
	score10: number;
}

/** The matches a statistic could use, out of all that pass the filters. */
export interface Coverage {
	covered: number;
	total: number;
}

export interface Mean {
	/** Unrounded; null without data, never 0. */
	value: number | null;
	n: number;
}
