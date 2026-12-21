// The grade grammar of the owner's sheet, pure and table-tested (docs/IMPORT.md, EXCEL-LAYOUT.md).
//
// A grade cell holds a number or a formula, and the formula shows where the number came from:
//   =9/1.2              raw points 9 of 12 on an old form: raw_total 9, raw_max 12, v1_1to3
//   =16/2               raw points 16 of 20 on a new form: v2_1to5
//   =(3+4+4+3)/2        the four item scores, typed out: items [3,4,4,3], total 14 of 20
//   =8, or 8            only the final grade: score_10 and nothing else
// grade = total / divider, and the divider is (items x top score) / 10, so it tells the form
// generation by itself: self and partner 1.2 (old) or 2 (new), coach 1.5 or 2.5, teams 0.9 or 1.5.
//
// What does not fit becomes score_10 only, plus a flag, never a guess: an unknown divider, a wrong
// number of items, a total above the maximum. A cell that is empty, 0, text or outside 1 to 10 is
// not a grade (no match_grade row, never a 0) and is flagged when it was not empty. When the
// formula's own result differs from the cached value the sheet showed, the cached value wins (it
// is what the Totaal sheets summed), the form data is dropped because it would contradict the
// score, and the row is flagged.

import type { FormVersion } from '../../../enums';
import type { CellValue } from '../xlsx/read';

/** The grade columns of the sheet, as the grade sources they feed. */
export const SHEET_GRADE_SOURCES = ['self', 'partner', 'coach', 'home_team', 'away_team'] as const;
export type SheetGradeSource = (typeof SHEET_GRADE_SOURCES)[number];

export function isSheetGradeSource(value: string): value is SheetGradeSource {
	return (SHEET_GRADE_SOURCES as readonly string[]).includes(value);
}

interface FormShape {
	divider: number;
	version: FormVersion;
	items: number;
	/** Highest score of one item on this generation of the form. */
	top: number;
}

const PLAYER_FORMS: FormShape[] = [
	{ divider: 1.2, version: 'v1_1to3', items: 4, top: 3 },
	{ divider: 2, version: 'v2_1to5', items: 4, top: 5 }
];
const TEAM_FORMS: FormShape[] = [
	{ divider: 0.9, version: 'v1_1to3', items: 3, top: 3 },
	{ divider: 1.5, version: 'v2_1to5', items: 3, top: 5 }
];

/** Known dividers per grade source (EXCEL-LAYOUT.md, answer 2). */
export const FORM_SHAPES: Record<SheetGradeSource, FormShape[]> = {
	self: PLAYER_FORMS,
	partner: PLAYER_FORMS,
	coach: [
		{ divider: 1.5, version: 'v1_1to3', items: 5, top: 3 },
		{ divider: 2.5, version: 'v2_1to5', items: 5, top: 5 }
	],
	home_team: TEAM_FORMS,
	away_team: TEAM_FORMS
};

export interface ParsedGrade {
	score10: number;
	formVersion: FormVersion | null;
	itemScores: number[] | null;
	rawTotal: number | null;
	rawMax: number | null;
}

export interface GradeCell {
	value: CellValue;
	formula: string | null;
	error?: string | null;
}

export interface GradeResult {
	grade: ParsedGrade | null;
	/** Codes of what was odd about the cell, e.g. 'unknown_divider'. */
	flags: string[];
}

/** The formula result and the cached value must agree to this many points. */
export const CACHED_TOLERANCE = 0.005;

const NUMBER = String.raw`\d+(?:\.\d+)?`;
const RATIO = new RegExp(`^(${NUMBER})/(${NUMBER})$`);
const ITEMS = new RegExp(`^\\((${NUMBER}(?:\\+${NUMBER})*)\\)/(${NUMBER})$`);
const CONSTANT = new RegExp(`^(${NUMBER})$`);

function scoreOnly(score10: number): ParsedGrade {
	return { score10, formVersion: null, itemScores: null, rawTotal: null, rawMax: null };
}

function inRange(score: number): boolean {
	return Number.isFinite(score) && score >= 1 && score <= 10;
}

/** Interprets one grade cell. */
export function parseGradeCell(source: SheetGradeSource, cell: GradeCell | null): GradeResult {
	if (!cell) return { grade: null, flags: [] };
	if (cell.error) return { grade: null, flags: ['grade_error'] };

	const cached = typeof cell.value === 'number' && Number.isFinite(cell.value) ? cell.value : null;

	if (cell.formula === null) {
		if (cell.value === null) return { grade: null, flags: [] };
		if (typeof cell.value === 'string') {
			return cell.value.trim() === ''
				? { grade: null, flags: [] }
				: { grade: null, flags: ['grade_not_a_number'] };
		}
		if (cached === null) return { grade: null, flags: ['grade_not_a_number'] };
		return inRange(cached)
			? { grade: scoreOnly(cached), flags: [] }
			: { grade: null, flags: ['grade_out_of_range'] };
	}

	const text = cell.formula.replace(/^=/, '').replace(/\s+/g, '');
	const flags: string[] = [];

	// =8: a constant behind a formula sign.
	const constant = CONSTANT.exec(text);
	if (constant) {
		const score = cached ?? Number(constant[1]);
		return inRange(score)
			? { grade: scoreOnly(score), flags }
			: { grade: null, flags: ['grade_out_of_range'] };
	}

	const ratio = RATIO.exec(text);
	const items = ITEMS.exec(text);
	if (!ratio && !items) {
		// Some other formula: the cached value is the only thing to go on.
		if (cached === null) return { grade: null, flags: ['formula_unrecognised'] };
		return inRange(cached)
			? { grade: scoreOnly(cached), flags: ['formula_unrecognised'] }
			: { grade: null, flags: ['formula_unrecognised', 'grade_out_of_range'] };
	}

	const divider = Number((ratio ?? items)![2]);
	const parts = ratio ? [Number(ratio[1])] : items![1].split('+').map(Number);
	const total = parts.reduce((sum, part) => sum + part, 0);
	const fromFormula = divider > 0 ? total / divider : Number.NaN;
	const score = cached ?? fromFormula;
	if (!inRange(score)) return { grade: null, flags: ['grade_out_of_range'] };

	const shape = FORM_SHAPES[source].find((candidate) => Math.abs(candidate.divider - divider) < 1e-9);
	if (!shape) return { grade: scoreOnly(score), flags: ['unknown_divider'] };

	if (cached !== null && Math.abs(cached - fromFormula) > CACHED_TOLERANCE) {
		return { grade: scoreOnly(score), flags: ['formula_cached_differs'] };
	}

	const rawMax = shape.items * shape.top;
	if (items) {
		if (parts.length !== shape.items) return { grade: scoreOnly(score), flags: ['item_count'] };
		if (parts.some((part) => !Number.isInteger(part) || part < 1 || part > shape.top)) {
			return { grade: scoreOnly(score), flags: ['item_out_of_range'] };
		}
	}
	if (total > rawMax) return { grade: scoreOnly(score), flags: ['raw_out_of_range'] };

	return {
		grade: {
			score10: score,
			formVersion: shape.version,
			itemScores: items ? parts : null,
			rawTotal: total,
			rawMax
		},
		flags
	};
}
