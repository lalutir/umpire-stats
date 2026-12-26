// Types of the tournament report importer (docs/IMPORT.md, "Tournament report"). Plain types.

import type { ImportRowStatus } from '../../../enums';
import type { Op } from '../types';

/** One line of the "Match Assignments" table, as printed. */
export interface Assignment {
	/** 'O50 Womens'. */
	competition: string;
	/** 'GER v FRA (W50)'. */
	matchText: string;
	home: string;
	away: string;
	/** YYYY-MM-DD, local time of the event. */
	date: string;
	/** HH:MM. */
	time: string;
	/** '4 - 2', or '2 - 2 (3 - 1 SO)'; null before the match was played. */
	result: string | null;
	/** 'U1', 'U2', 'RU', ... */
	role: string;
}

export interface Report {
	event: string;
	location: string | null;
	dates: string | null;
	enteredBy: string | null;
	/** The overall mark as printed. Shown to the owner, never stored as a grade. */
	mark: string | null;
	/** The written feedback, '' when there is none. */
	notes: string;
	assignments: Assignment[];
}

export interface ReportFile {
	name: string;
	sha256: string;
	size: number;
	storedPath: string;
}

/** What import_row.raw_json holds: the report once, then one row per assignment. */
export type RawReportRow =
	| { version: 1; kind: 'report'; file: ReportFile; report: Omit<Report, 'assignments'> }
	| { version: 1; kind: 'assignment'; assignment: Assignment };

export interface ReportInputRow {
	id: string;
	rowNo: number;
	status: ImportRowStatus;
	raw: RawReportRow;
}

/** A match an assignment can be linked to. */
export interface MatchChoice {
	matchId: string;
	homeCountry: string | null;
	awayCountry: string | null;
	category: string | null;
	competition: string | null;
	season: string;
	date: string | null;
}

export interface AssignmentOutcome {
	rowId: string;
	/** Names the row in the form fields of the preview. */
	ref: string;
	assignment: Assignment;
	/** Only U1 and U2 are imported. */
	imported: boolean;
	status: ImportRowStatus;
	/** Why nothing is written: a code, translated in the UI. */
	reason: 'reserve' | 'not_linked' | 'match_taken' | 'date_differs' | 'unchanged' | null;
	matchId: string | null;
	/** The match as shown, when linked. */
	match: MatchChoice | null;
	choices: MatchChoice[];
	/** What the run fills in on the match. */
	fills: { date: string | null; time: string | null; score: string | null };
}

export interface NoteOutcome {
	/** Covers the match and both texts: a choice made for other texts does not apply. */
	ref: string;
	match: MatchChoice;
	status: 'added' | 'unchanged' | 'kept' | 'replaced';
	/** The other text the match already has; '' when the owner cleared the note, null when none. */
	existing: string | null;
}

export interface TournamentGradeOutcome {
	competition: string;
	season: string;
	/** The grade the app has, or null. The report's mark never changes it. */
	score10: number | null;
}

export interface ReportOutcome {
	report: Omit<Report, 'assignments'>;
	rows: AssignmentOutcome[];
	notes: NoteOutcome[];
	grades: TournamentGradeOutcome[];
	totals: { dated: number; updated: number; notes: number; reserve: number; unlinked: number };
	/** Undo journal per import_row id. */
	journals: Map<string, Op[]>;
}
