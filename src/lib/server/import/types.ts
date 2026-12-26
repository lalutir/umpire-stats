// Types shared by the import pipeline: what the owner decides, what a run does (an Outcome), the
// raw row kept per file, and the journal an undo walks back. Plain types, no imports of runtime code.

import type { CompetitionScope, GradeSource, ImportRowStatus } from '../../enums';
import type { SnapshotNote } from '../db/revisions';
import type { Signal } from '../tournaments/suggest';
import type { Candidate, NameKind } from './entities';
import type { FormKind, TemplateId } from './pdf/forms';
import type { ParsedForm } from './pdf/parse';

/** What the owner decided on the preview page. Anything not decided takes its safe default. */
export interface Decisions {
	/** name reference id -> 'new', or the id of a candidate the name is another spelling of. */
	names: Record<string, string>;
	/** group id -> the id of an existing (Excel) match this group's forms belong to. */
	links: Record<string, string>;
	/** `${group id}:${grade source}` -> what to do when the match already has another grade. */
	grades: Record<string, 'keep' | 'replace'>;
	/** Note conflict reference -> write the form's text over the note changed by hand. */
	notes?: Record<string, 'replace'>;
	/**
	 * Excel runs only, absent for PDF runs: row reference -> 'apply' to write a shifted row over
	 * its match, or 'new' to make a new match instead of the proposed link.
	 */
	rows?: Record<string, 'apply' | 'new'>;
	// The rest belongs to RefAssist runs and is absent elsewhere. `rows` and `links` are used too.
	/** Card reference -> make a new match although an existing one could be the same. */
	fresh?: Record<string, true>;
	/** Missing match reference -> set that scheduled match to cancelled. */
	cancel?: Record<string, true>;
	/** Competition reference -> the scope of a competition the run creates. */
	scope?: Record<string, CompetitionScope>;
	/** Split reference -> the corrected competition name. */
	comp?: Record<string, string>;
	/** Split reference -> the corrected round; '' is no round. */
	round?: Record<string, string>;
	/** Tournament report runs: assignment reference -> not to be imported. */
	skip?: Record<string, true>;
	/** PDF and RefAssist runs: match reference -> 'none', 'new' or a tournament id. */
	events?: Record<string, string>;
	/** Proposal reference -> the name of a tournament the run creates. */
	eventNames?: Record<string, string>;
}

/** A proposed tournament for one match, as the preview shows it. */
export interface EventSuggestion {
	ref: string;
	matchId: string;
	proposalRef: string;
	/** The name a new tournament would get. */
	name: string;
	signals: Signal[];
	date: string | null;
	/** What the form shows selected: 'none', 'new' or a tournament id. */
	value: string;
	/** The tournaments of the season of the match. */
	choices: { id: string; name: string }[];
}

export const NO_DECISIONS: Decisions = { names: {}, links: {}, grades: {} };

/** A decision that does not fit the preview it was made on (a stale or forged form field). */
export class InvalidDecisionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'InvalidDecisionError';
	}
}

/** The raw row of one PDF, as stored in import_row.raw_json and kept forever. */
export interface RawPdfRow {
	version: 1;
	file: { name: string; sha256: string; size: number; storedPath: string | null };
	parsed: ParsedForm | null;
	error: { code: string; message: string } | null;
}

/** One input row of an import run. */
export interface InputRow {
	id: string;
	rowNo: number;
	status: ImportRowStatus;
	raw: RawPdfRow;
}

export interface FileOutcome {
	rowId: string;
	rowNo: number;
	fileName: string;
	/** 'created' and 'updated' mean "will be" in a preview and "was" after the run. */
	status: ImportRowStatus;
	/** Why a row was skipped, a duplicate or failed (a code, translated in the UI). */
	reason: string | null;
	kind: FormKind | null;
	template: TemplateId | null;
	source: GradeSource | null;
	score10: number | null;
	groupId: string | null;
	matchId: string | null;
}

export interface GradeConflict {
	source: GradeSource;
	existing: number;
	incoming: number;
	decision: 'keep' | 'replace';
}

/** A note changed by hand that a form's text differs from. */
export interface NoteConflict {
	/** Covers the match, the source and both texts: a choice made for other texts does not apply. */
	ref: string;
	source: GradeSource;
	/** '' when the owner cleared the note. */
	existing: string;
	incoming: string;
	decision: 'keep' | 'replace';
}

/** An existing match (from the Excel sheet or entered by hand) that this group's forms may belong to. */
export interface ExcelCandidate {
	matchId: string;
	seqInSeason: number | null;
	partnerName: string | null;
	partnerMatches: boolean;
	cards: { green: number | null; yellow: number | null; red: number | null };
	/** Per grade source present on both sides. */
	grades: Array<{ source: GradeSource; existing: number; incoming: number; equal: boolean }>;
	score: number;
}

export interface GroupOutcome {
	id: string;
	date: string;
	kickoffAt: string;
	home: string;
	away: string;
	classLabel: string | null;
	/** The competition and cup round read from the class label (competition-split.ts). */
	competition?: string | null;
	round?: string | null;
	discipline: 'indoor' | 'outdoor' | null;
	target: 'new' | 'existing' | 'linked' | 'restored';
	matchId: string | null;
	candidates: ExcelCandidate[];
	chosenLink: string | null;
	conflicts: GradeConflict[];
	noteConflicts: NoteConflict[];
	warnings: string[];
	/** Card counts are unknown after the run: they belong on the worklist. */
	cardsUnknown: boolean;
	failed: boolean;
}

export interface NameOutcome {
	refId: string;
	kind: NameKind;
	printed: string;
	action: 'existing' | 'alias' | 'created';
	entityId: string | null;
	displayName: string;
	candidates: Candidate[];
	/** The decision that was applied: 'new' or a candidate id; null when nothing was to decide. */
	choice: string | null;
	uses: number;
}

export interface Totals {
	files: number;
	matchesCreated: number;
	matchesExisting: number;
	matchesLinked: number;
	gradesAdded: number;
	gradesReplaced: number;
	gradesLinked: number;
	skipped: number;
	duplicates: number;
	failed: number;
}

export interface Outcome {
	files: FileOutcome[];
	groups: GroupOutcome[];
	names: NameOutcome[];
	totals: Totals;
	/** Proposed tournaments for the matches the run writes. */
	events?: EventSuggestion[];
	/** Undo journal per import_row id. */
	journals: Map<string, Op[]>;
}

/** What applying a run changed, so that an undo can walk it back. */
export type Op =
	| { op: 'match_created'; matchId: string }
	| { op: 'match_restored'; matchId: string }
	| {
			op: 'match_filled';
			matchId: string;
			before: Record<string, unknown>;
			after: Record<string, unknown>;
	  }
	| { op: 'grade_added'; matchId: string; gradeId: string; source: GradeSource }
	| {
			op: 'grade_replaced';
			matchId: string;
			gradeId: string;
			source: GradeSource;
			before: Record<string, unknown>;
			after: { score10: number; attachmentId: string | null };
	  }
	| {
			op: 'grade_linked';
			matchId: string;
			gradeId: string;
			source: GradeSource;
			before: Record<string, unknown>;
			after: { score10: number; attachmentId: string };
	  }
	/** Last revision of the match after the run wrote to it: an undo refuses when it has moved on. */
	| { op: 'revision_mark'; matchId: string; revisionNo: number }
	/** A feedback note written by the run; an undo puts `before` back, or hides the new note. */
	| {
			op: 'note_written';
			matchId: string;
			source: GradeSource;
			before: SnapshotNote | null;
	  }
	| { op: 'attachment_created'; attachmentId: string }
	/** A tournament grade (Excel import) written by the run; an undo soft deletes it. */
	| { op: 'tournament_grade_added'; id: string }
	| { op: 'alias_created'; table: 'person_alias' | 'team_alias'; id: string }
	/** A tournament or day the run created; an undo soft deletes it when nothing else uses it. */
	| { op: 'tournament_created'; id: string; values: Record<string, string | null> }
	| { op: 'day_created'; id: string; tournamentId: string };
