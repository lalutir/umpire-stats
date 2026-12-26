// Types of the Excel importer: the raw row kept per sheet row (import_row.raw_json, kept forever),
// the typed row derived from it, and what an import run reports (an ExcelOutcome). Plain types.

import type { GradeSource, ImportRowStatus, MatchScope } from '../../../enums';
import type { Candidate } from '../entities';
import type { Op } from '../types';
import type { CellValue } from '../xlsx/read';
import type { ParsedGrade, SheetGradeSource } from './grades';

/** The columns of the data sheets, by what they mean (the header text may move or be renamed). */
export const EXCEL_FIELDS = [
	'seq',
	'cijfer',
	'self',
	'partner',
	'coach',
	'home_team',
	'away_team',
	'green',
	'yellow',
	'red',
	'partnerName',
	'country1',
	'country2',
	'competition',
	'category'
] as const;
export type ExcelField = (typeof EXCEL_FIELDS)[number];

/** One non-empty cell of a sheet row, as read: the column letter, the cached value and the formula. */
export interface RawCell {
	c: string;
	v: CellValue;
	f: string | null;
	/** An error value such as '#DIV/0!'. */
	e?: string;
}

interface RawBase {
	version: 1;
	sheet: string;
	/** The row number in the sheet. */
	sheetRow: number;
	cells: RawCell[];
}

/** A match row: carries its own column map, so it can be typed again from the stored row alone. */
export interface RawMatchRow extends RawBase {
	kind: 'match';
	scope: MatchScope;
	/** '2024-2025', from the season row above it. */
	season: string;
	/** The '#' of the sheet; the position in the season when the cell is empty. */
	seq: number;
	/** 1 for the first row with this seq in the scope and season, 2 for the second. */
	n: number;
	externalId: string;
	columns: Partial<Record<ExcelField, string>>;
}

/** A row that is not imported and why (a code). Kept raw, never half-imported. */
export interface RawFailedRow extends RawBase {
	kind: 'failed';
	scope: MatchScope;
	season: string | null;
	code: string;
}

/** Rows that carry no match: the header, a season row, and every cell of the Totaal sheets. */
export interface RawStructuralRow extends RawBase {
	kind: 'header' | 'season' | 'totals';
	scope: MatchScope | null;
	season?: string | null;
}

export type RawExcelRow = RawMatchRow | RawFailedRow | RawStructuralRow;

/** One input row of an Excel run (an import_row with its raw row parsed). */
export interface ExcelInputRow {
	id: string;
	rowNo: number;
	sheet: string | null;
	status: ImportRowStatus;
	error: string | null;
	raw: RawExcelRow;
}

export interface TypedRow {
	scope: MatchScope;
	season: string;
	seq: number;
	n: number;
	externalId: string;
	sheet: string;
	sheetRow: number;
	/** The partner as written, cleaned; null for an empty cell and for the '(blank)' artefact. */
	partner: string | null;
	cards: { green: number | null; yellow: number | null; red: number | null };
	/** The sheet's own overall grade ('Cijfer'), for verification only. */
	legacy: number | null;
	/** The Cijfer is a typed number, not a formula (the international tournament grade is typed). */
	legacyTyped: boolean;
	grades: Partial<Record<SheetGradeSource, ParsedGrade>>;
	/** International rows only, trimmed; null when empty. */
	international: {
		homeCountry: string | null;
		awayCountry: string | null;
		competition: string | null;
		category: string | null;
	} | null;
	/** Codes of what was odd in the row ('unknown_divider:self', 'cijfer_not_reproducible', ...). */
	flags: string[];
}

// --- What a run reports ----------------------------------------------------------------------------

/** How a sheet row met its match. */
export type RowTarget = 'new' | 'own' | 'linked' | 'restored';

export interface FieldDiff {
	/** 'cards_green', 'partner', 'legacy', 'grade:self', ... */
	field: string;
	before: string | number | null;
	after: string | number | null;
}

export interface LinkChoice {
	matchId: string;
	/** A strict candidate agrees on partner and grades; a near one only on season and partner. */
	tier: 'strict' | 'near';
	date: string | null;
	homeTeam: string | null;
	awayTeam: string | null;
	classLabel: string | null;
	partnerName: string | null;
	cards: { green: number | null; yellow: number | null; red: number | null };
	/** Per grade source present on both sides. */
	grades: Array<{ source: GradeSource; sheet: number; existing: number; equal: boolean }>;
}

export interface ExcelRowOutcome {
	rowId: string;
	/** Row number in the sheet. */
	rowNo: number;
	sheet: string;
	scope: MatchScope | null;
	season: string | null;
	seq: number | null;
	n: number | null;
	externalId: string | null;
	/** 'created' and 'updated' mean "will be" in a preview and "was" after the run. */
	status: ImportRowStatus;
	/** Why a row was skipped or failed (a code, translated in the UI). */
	reason: string | null;
	target: RowTarget | null;
	matchId: string | null;
	partner: string | null;
	flags: string[];
	diffs: FieldDiff[];
	/** The grades of the row (self, partner, ...) as shown in the preview. */
	grades: Array<{ source: GradeSource; score10: number }>;
	/** A row the owner may want to look at or decide on. */
	needsDecision: 'shifted' | 'link' | null;
	/** Link candidates (strict first) and the one chosen, for a row that found no match of its own. */
	links: LinkChoice[];
	chosenLink: string | null;
	/** What a link target is: a shifted row shows both partner names. */
	shifted: { existingPartner: string | null; sheetPartner: string | null } | null;
}

export interface ExcelNameOutcome {
	refId: string;
	printed: string;
	action: 'existing' | 'alias' | 'created';
	displayName: string;
	candidates: Candidate[];
	/** The decision that was applied: 'new' or a candidate id; null when nothing was to decide. */
	choice: string | null;
	uses: number;
}

export interface TournamentOutcome {
	competition: string;
	season: string;
	/** 'created' for a new grade, 'unchanged' when it is there, 'differs' when another value is kept,
	 *  'mixed' when the typed values differ (no grade) and 'none' when nothing is typed. */
	status: 'created' | 'unchanged' | 'differs' | 'mixed' | 'none';
	score10: number | null;
	existing: number | null;
	rows: number;
}

export interface ExcelTotals {
	rows: number;
	created: number;
	updated: number;
	unchanged: number;
	failed: number;
	/** Rows linked to a match from the PDFs, and rows held back as a shifted row. */
	linked: number;
	shifted: number;
	gradesAdded: number;
	gradesChanged: number;
	tournamentGrades: number;
	needsDecision: number;
}

export interface ExcelOutcome {
	rows: ExcelRowOutcome[];
	names: ExcelNameOutcome[];
	tournaments: TournamentOutcome[];
	/** Run-level warnings: 'sheet_absent:<sheet>', 'many_changes:<scope>:<season>', 'similar_names:<a>|<b>', ... */
	warnings: string[];
	totals: ExcelTotals;
	/** Undo journal per import_row id. */
	journals: Map<string, Op[]>;
}
