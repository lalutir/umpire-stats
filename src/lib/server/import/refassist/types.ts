// What the RefAssist import reads from a saved appointments page, what a run does with it and what
// is kept per card. Only these fields ever leave the parser: the page also holds a token and account
// ids, which are never read (docs/IMPORT.md, "Parser rules"). Plain types.

import type { Discipline, ImportRowStatus, MatchStatus, CompetitionScope } from '../../../enums';
import type { NameKind, Candidate } from '../entities';
import type { Op, EventSuggestion } from '../types';

export interface MatchCard {
	kind: 'match';
	/** data-matchid, the external id of the match. */
	matchId: string;
	home: string;
	away: string;
	/** YYYY-MM-DD, Europe/Amsterdam. */
	date: string;
	/** 'HH:MM', local. */
	time: string | null;
	kickoffAt: string | null;
	season: string;
	/** Null for a role that is not recognised. */
	role: 'umpire' | 'reserve' | null;
	roleText: string | null;
	discipline: Discipline | null;
	venue: string | null;
	address: string[];
	/** The 'Poules' field as printed. */
	poules: string | null;
	/** The same without the pool letter. */
	competitionText: string | null;
	/** Name of the tournament card whose dates hold this match. */
	tournament: string | null;
	/** 'x. surname'; the first one is the umpire partner. */
	colleagues: string[];
	flags: string[];
}

export interface TournamentCard {
	kind: 'tournament';
	title: string;
	from: string | null;
	to: string | null;
	location: string | null;
}

export type CardFailure = 'no_id' | 'no_teams' | 'no_date' | 'duplicate_card';

export interface FailedCard {
	kind: 'failed';
	code: CardFailure;
	matchId: string | null;
	home: string | null;
	away: string | null;
	date: string | null;
}

export type Card = MatchCard | TournamentCard | FailedCard;

/** The raw row of one card, as stored in import_row.raw_json and kept forever. */
export type RawRefassistRow = Card & { version: 1 };

export interface RefassistInputRow {
	id: string;
	rowNo: number;
	status: ImportRowStatus;
	raw: RawRefassistRow;
}

/** A field on an existing match that differs from the card and is only written when asked. */
export interface CardDiff {
	field:
		| 'date'
		| 'venue'
		| 'round'
		| 'status'
		| 'home'
		| 'away'
		| 'partner'
		| 'discipline'
		| 'role';
	before: string | null;
	after: string | null;
}

export interface LinkOption {
	matchId: string;
	kind: 'fixture' | 'excel';
	date: string | null;
	seq: number | null;
	home: string | null;
	away: string | null;
	partnerName: string | null;
	kickoffAt: string | null;
}

export type RowReason =
	| 'unchanged'
	| 'differences'
	| 'reserve'
	| 'unknown_role'
	| 'flagged'
	| 'ambiguous'
	| 'deleted'
	| 'write_failed'
	| CardFailure;

export interface RefassistRowOutcome {
	rowId: string;
	rowNo: number;
	/** Reference in the decision fields (row.<ref>, link.<ref>); null for a failed card. */
	ref: string | null;
	status: ImportRowStatus;
	reason: RowReason | null;
	target: 'new' | 'existing' | 'linked' | 'restored' | null;
	matchId: string | null;
	date: string | null;
	time: string | null;
	home: string | null;
	away: string | null;
	partner: string | null;
	role: string | null;
	competition: string | null;
	round: string | null;
	/** The status the match gets, for a new one. */
	matchStatus: MatchStatus | null;
	flags: string[];
	diffs: CardDiff[];
	/** Skipped by default, can be included with row.<ref>=apply. */
	includable: boolean;
	/** The owner asked for the differences or the inclusion. */
	applied: boolean;
	links: LinkOption[];
	chosenLink: string | null;
}

/** One distinct competition text of the upload and how it is split; the owner can correct it. */
export interface SplitOutcome {
	ref: string;
	text: string;
	tournament: string | null;
	competition: string;
	round: string | null;
	cards: number;
}

export interface CompetitionOutcome {
	ref: string;
	name: string;
	season: string;
	scope: CompetitionScope;
}

export interface MissingOutcome {
	ref: string;
	matchId: string;
	date: string | null;
	home: string | null;
	away: string | null;
	cancel: boolean;
}

export interface RefassistNameOutcome {
	refId: string;
	kind: NameKind;
	printed: string;
	action: 'existing' | 'alias' | 'created';
	displayName: string;
	candidates: Candidate[];
	choice: string | null;
}

export interface TournamentNote {
	title: string;
	from: string | null;
	to: string | null;
}

export interface RefassistTotals {
	cards: number;
	created: number;
	updated: number;
	unchanged: number;
	skipped: number;
	failed: number;
	different: number;
	needsDecision: number;
	cancelled: number;
	tournaments: number;
}

export interface RefassistOutcome {
	rows: RefassistRowOutcome[];
	splits: SplitOutcome[];
	/** Competitions this run creates. */
	competitions: CompetitionOutcome[];
	missing: MissingOutcome[];
	names: RefassistNameOutcome[];
	tournaments: TournamentNote[];
	totals: RefassistTotals;
	/** Proposed tournaments for the matches the run writes; absent on runs stored before them. */
	events?: EventSuggestion[];
	/** Undo journal per import_row id. */
	journals: Map<string, Op[]>;
}
