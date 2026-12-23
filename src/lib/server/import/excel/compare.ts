// The three-way compare behind a re-import: what the sheet says now (wanted), what the sheet said at
// the last import (base) and what the database holds now (have). It is pure, one decision per field.
//
//   - A blank cell never deletes: the value stays, and the row is flagged when the sheet had a value
//     there at the last import.
//   - A sheet value that did not change since the last import never overwrites a later edit made in
//     the app (wanted = base, so the owner's value in have stays).
//   - A sheet value that did change is written, with a revision and a diff in the preview.
//   - Without a base (the row was never applied, or its run was undone) a different value that is
//     already there is kept and flagged: there is no telling who changed it.
//   - `fillOnly` is for a match that came from the feedback PDFs: only empty fields are filled, a
//     different value is kept and flagged, the PDF stays the source of truth for what it holds.
//   - `force` is for a row the owner chose to apply (a shifted row) and for a restored match.

import type { ParsedGrade } from './grades';

export type FieldAction = 'none' | 'set' | 'kept_differs' | 'kept_blank';

export interface FieldInput<T> {
	/** The sheet now; null for a blank cell. */
	wanted: T | null;
	/** The sheet at the last import: undefined when there is none, null when the cell was blank. */
	base: T | null | undefined;
	/** The database now; null for an empty field. */
	have: T | null;
	same?: (a: T, b: T) => boolean;
	force?: boolean;
	fillOnly?: boolean;
}

export function threeWay<T>(input: FieldInput<T>): FieldAction {
	const same = input.same ?? ((a: T, b: T) => a === b);
	const { wanted, base, have } = input;
	// A blank cell where the sheet said something at the last import: the value stays, the row says so.
	if (wanted === null) return base !== undefined && base !== null && have !== null ? 'kept_blank' : 'none';
	if (have !== null && same(wanted, have)) return 'none';
	if (base !== undefined && base !== null && same(wanted, base)) return 'none';
	if (input.force) return 'set';
	if (have === null) return 'set';
	if (input.fillOnly) return 'kept_differs';
	if (base === undefined) return 'kept_differs';
	return 'set';
}

// --- Grades ----------------------------------------------------------------------------------------

/** The part of a stored grade that the sheet can state. */
export interface StoredGradeData {
	score10: number;
	formVersion: string | null;
	itemScoresJson: string | null;
	rawTotal: number | null;
	rawMax: number | null;
}

const EXACT = 1e-9;

function itemsKey(items: number[] | null): string | null {
	return items === null ? null : JSON.stringify(items);
}

/** The sheet's grade as the form data a stored grade would carry. */
export function storedFormOf(grade: ParsedGrade): StoredGradeData {
	return {
		score10: grade.score10,
		formVersion: grade.formVersion,
		itemScoresJson: itemsKey(grade.itemScores),
		rawTotal: grade.rawTotal,
		rawMax: grade.rawMax
	};
}

/** The same grade: the same score and the same form data. */
export function sameStoredGrade(a: StoredGradeData, b: StoredGradeData): boolean {
	return (
		Math.abs(a.score10 - b.score10) < EXACT &&
		a.formVersion === b.formVersion &&
		a.itemScoresJson === b.itemScoresJson &&
		a.rawTotal === b.rawTotal &&
		a.rawMax === b.rawMax
	);
}

/** The same grade as far as the score goes, to within a tolerance (a sheet rounds). */
export function sameScore(tolerance: number) {
	return (a: StoredGradeData, b: StoredGradeData) => Math.abs(a.score10 - b.score10) <= tolerance;
}

export function gradeAction(input: {
	wanted: ParsedGrade | undefined;
	base: ParsedGrade | null | undefined;
	have: StoredGradeData | null;
	force?: boolean;
	fillOnly?: boolean;
	/** The tolerance of a score comparison when only the score counts (a PDF-created match). */
	tolerance?: number;
}): FieldAction {
	return threeWay<StoredGradeData>({
		wanted: input.wanted ? storedFormOf(input.wanted) : null,
		base: input.base === undefined ? undefined : input.base ? storedFormOf(input.base) : null,
		have: input.have,
		same: input.fillOnly ? sameScore(input.tolerance ?? EXACT) : sameStoredGrade,
		force: input.force,
		fillOnly: input.fillOnly
	});
}
