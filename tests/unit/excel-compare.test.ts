import { describe, expect, it } from 'vitest';
import {
	gradeAction,
	sameStoredGrade,
	storedFormOf,
	threeWay
} from '../../src/lib/server/import/excel/compare';
import type { ParsedGrade } from '../../src/lib/server/import/excel/grades';

describe('threeWay on a plain field (cards)', () => {
	it('does nothing when the database already has the sheet value', () => {
		expect(threeWay({ wanted: 2, base: 2, have: 2 })).toBe('none');
		expect(threeWay({ wanted: 2, base: undefined, have: 2 })).toBe('none');
	});

	it('writes a value into an empty field', () => {
		expect(threeWay({ wanted: 2, base: undefined, have: null })).toBe('set');
		expect(threeWay({ wanted: 2, base: null, have: null })).toBe('set');
	});

	it('writes a value the sheet changed since the last import', () => {
		expect(threeWay({ wanted: 3, base: 2, have: 2 })).toBe('set');
	});

	it('does not revert an edit made in the app when the sheet did not change', () => {
		expect(threeWay({ wanted: 2, base: 2, have: 5 })).toBe('none');
		// ... not even a field the owner emptied.
		expect(threeWay({ wanted: 2, base: 2, have: null })).toBe('none');
	});

	it('writes a changed sheet value over a value edited in the app (the sheet is the newer statement)', () => {
		expect(threeWay({ wanted: 3, base: 2, have: 5 })).toBe('set');
	});

	it('never deletes: a blank cell keeps the value and says so', () => {
		expect(threeWay({ wanted: null, base: 2, have: 2 })).toBe('kept_blank');
		expect(threeWay({ wanted: null, base: 2, have: 2, force: true })).toBe('kept_blank');
		// No flag when the sheet never had a value there (the value came from the app).
		expect(threeWay({ wanted: null, base: undefined, have: 2 })).toBe('none');
		expect(threeWay({ wanted: null, base: null, have: 2 })).toBe('none');
		expect(threeWay({ wanted: null, base: 2, have: null })).toBe('none');
		expect(threeWay({ wanted: null, base: null, have: null })).toBe('none');
	});

	it('keeps and flags a different value when there is no base to tell who changed it', () => {
		expect(threeWay({ wanted: 3, base: undefined, have: 2 })).toBe('kept_differs');
	});

	it('only fills empty fields on a match that came from the PDFs', () => {
		expect(threeWay({ wanted: 3, base: 2, have: 2, fillOnly: true })).toBe('kept_differs');
		expect(threeWay({ wanted: 3, base: undefined, have: null, fillOnly: true })).toBe('set');
		expect(threeWay({ wanted: 3, base: 3, have: 5, fillOnly: true })).toBe('none');
	});

	it('writes over a different value when the owner applies the row', () => {
		expect(threeWay({ wanted: 3, base: undefined, have: 2, force: true })).toBe('set');
		expect(threeWay({ wanted: 3, base: 3, have: 3, force: true })).toBe('none');
	});
});

const grade = (score10: number, extra: Partial<ParsedGrade> = {}): ParsedGrade => ({
	score10,
	formVersion: null,
	itemScores: null,
	rawTotal: null,
	rawMax: null,
	...extra
});

describe('gradeAction', () => {
	const stored = (data: ParsedGrade) => storedFormOf(data);

	it('is unchanged when score and form data are the same', () => {
		const wanted = grade(7.5, { formVersion: 'v1_1to3', rawTotal: 9, rawMax: 12 });
		expect(gradeAction({ wanted, base: wanted, have: stored(wanted) })).toBe('none');
	});

	it('changes a grade whose score or form data the sheet changed', () => {
		const before = grade(7.5, { formVersion: 'v1_1to3', rawTotal: 9, rawMax: 12 });
		const after = grade(8, { formVersion: 'v2_1to5', rawTotal: 16, rawMax: 20 });
		expect(gradeAction({ wanted: after, base: before, have: stored(before) })).toBe('set');
	});

	it('adds a grade the database does not have', () => {
		expect(gradeAction({ wanted: grade(8), base: undefined, have: null })).toBe('set');
	});

	it('does not bring back a grade the owner removed when the sheet did not change', () => {
		expect(gradeAction({ wanted: grade(8), base: grade(8), have: null })).toBe('none');
	});

	it('keeps a grade when the cell went blank', () => {
		expect(gradeAction({ wanted: undefined, base: grade(8), have: stored(grade(8)) })).toBe(
			'kept_blank'
		);
	});

	it('compares only the score, to a tolerance, on a match from the PDFs', () => {
		const have = { ...stored(grade(7.5)), formVersion: 'v2_1to5', itemScoresJson: '{"a":3}' };
		expect(
			gradeAction({ wanted: grade(7.52), base: undefined, have, fillOnly: true, tolerance: 0.05 })
		).toBe('none');
		expect(
			gradeAction({ wanted: grade(7.9), base: undefined, have, fillOnly: true, tolerance: 0.05 })
		).toBe('kept_differs');
	});

	it('knows form data when it compares', () => {
		const a = stored(
			grade(8, { itemScores: [3, 4, 4, 3], formVersion: 'v2_1to5', rawTotal: 14, rawMax: 20 })
		);
		const b = stored(
			grade(8, { itemScores: [3, 3, 4, 4], formVersion: 'v2_1to5', rawTotal: 14, rawMax: 20 })
		);
		expect(sameStoredGrade(a, a)).toBe(true);
		expect(sameStoredGrade(a, b)).toBe(false);
	});
});
