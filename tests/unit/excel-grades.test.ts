import { describe, expect, it } from 'vitest';
import {
	parseGradeCell,
	SHEET_GRADE_SOURCES,
	type GradeCell,
	type SheetGradeSource
} from '../../src/lib/server/import/excel/grades';

const f = (formula: string, value: number | string | null): GradeCell => ({ formula, value });
const typed = (value: GradeCell['value']): GradeCell => ({ formula: null, value });

describe('the grade grammar: formulas show the form data behind a grade', () => {
	// The examples of docs/EXCEL-LAYOUT.md and docs/IMPORT.md, with the cached value Excel shows.
	it.each<[string, SheetGradeSource, GradeCell, Record<string, unknown>]>([
		[
			'=9/1.2 (old self form, total only)',
			'self',
			f('=9/1.2', 7.5),
			{ score10: 7.5, formVersion: 'v1_1to3', itemScores: null, rawTotal: 9, rawMax: 12 }
		],
		[
			'=16/2 (new partner form, total only)',
			'partner',
			f('=16/2', 8),
			{ score10: 8, formVersion: 'v2_1to5', itemScores: null, rawTotal: 16, rawMax: 20 }
		],
		[
			'=(3+4+4+3)/2 (new self form, items typed out)',
			'self',
			f('=(3+4+4+3)/2', 7),
			{ score10: 7, formVersion: 'v2_1to5', itemScores: [3, 4, 4, 3], rawTotal: 14, rawMax: 20 }
		],
		[
			'=(5+4+4+4+4)/2.5 (new coach form)',
			'coach',
			f('=(5+4+4+4+4)/2.5', 8.4),
			{
				score10: 8.4,
				formVersion: 'v2_1to5',
				itemScores: [5, 4, 4, 4, 4],
				rawTotal: 21,
				rawMax: 25
			}
		],
		[
			'=(3+3+2+3+3)/1.5 (old coach form)',
			'coach',
			f('=(3+3+2+3+3)/1.5', 14 / 1.5),
			{ formVersion: 'v1_1to3', itemScores: [3, 3, 2, 3, 3], rawTotal: 14, rawMax: 15 }
		],
		[
			'=7/0.9 (old home team form)',
			'home_team',
			f('=7/0.9', 7 / 0.9),
			{ formVersion: 'v1_1to3', rawTotal: 7, rawMax: 9 }
		],
		[
			'=12/1.5 (new away team form)',
			'away_team',
			f('=12/1.5', 8),
			{ score10: 8, formVersion: 'v2_1to5', rawTotal: 12, rawMax: 15 }
		],
		[
			'=11/1.5 (old coach form, total only)',
			'coach',
			f('=11/1.5', 11 / 1.5),
			{ formVersion: 'v1_1to3', rawTotal: 11, rawMax: 15 }
		]
	])('%s', (_label, source, cell, expected) => {
		const result = parseGradeCell(source, cell);
		expect(result.flags).toEqual([]);
		expect(result.grade).toMatchObject(expected);
	});

	it('gives the score only for =8 and for a typed 8', () => {
		for (const cell of [f('=8', 8), typed(8)]) {
			const result = parseGradeCell('self', cell);
			expect(result).toEqual({
				grade: { score10: 8, formVersion: null, itemScores: null, rawTotal: null, rawMax: null },
				flags: []
			});
		}
	});

	it('keeps the cached value as the score, not a recomputation', () => {
		const result = parseGradeCell('self', f('=9/1.2', 7.5));
		expect(result.grade?.score10).toBe(7.5);
		const noCache = parseGradeCell('self', f('=9/1.2', null));
		expect(noCache.grade?.score10).toBeCloseTo(7.5, 12);
		expect(noCache.grade?.rawTotal).toBe(9);
	});

	it('uses the same dividers for the same source on both form generations only', () => {
		// The dividers per source, as in EXCEL-LAYOUT.md.
		const table: Array<[SheetGradeSource, string, string]> = [
			['self', '1.2', 'v1_1to3'],
			['self', '2', 'v2_1to5'],
			['partner', '1.2', 'v1_1to3'],
			['partner', '2', 'v2_1to5'],
			['coach', '1.5', 'v1_1to3'],
			['coach', '2.5', 'v2_1to5'],
			['home_team', '0.9', 'v1_1to3'],
			['home_team', '1.5', 'v2_1to5'],
			['away_team', '0.9', 'v1_1to3'],
			['away_team', '1.5', 'v2_1to5']
		];
		for (const [source, divider, version] of table) {
			const value = 8 * Number(divider);
			const result = parseGradeCell(source, f(`=${value}/${divider}`, 8));
			expect(result.grade?.formVersion, `${source} /${divider}`).toBe(version);
			expect(result.grade?.rawMax).toBe(Number(divider) * 10);
		}
	});
});

describe('what does not fit becomes the score only, plus a flag', () => {
	it('flags an unknown divider', () => {
		const result = parseGradeCell('self', f('=9/1.1', 8.18));
		expect(result.grade).toEqual({
			score10: 8.18,
			formVersion: null,
			itemScores: null,
			rawTotal: null,
			rawMax: null
		});
		expect(result.flags).toEqual(['unknown_divider']);
	});

	it('flags a divider that belongs to another source', () => {
		// 0.9 is a team divider; a self form has 1.2 or 2.
		const result = parseGradeCell('self', f('=7/0.9', 7.78));
		expect(result.flags).toEqual(['unknown_divider']);
		expect(result.grade?.formVersion).toBeNull();
	});

	it('flags a wrong number of items', () => {
		const result = parseGradeCell('self', f('=(3+4+4)/2', 5.5));
		expect(result.flags).toEqual(['item_count']);
		expect(result.grade).toMatchObject({ score10: 5.5, itemScores: null, rawTotal: null });
		const five = parseGradeCell('self', f('=(3+4+4+3+3)/2', 8.5));
		expect(five.flags).toEqual(['item_count']);
	});

	it('flags an item above the top score of the form, and a total above the maximum', () => {
		expect(parseGradeCell('self', f('=(4+2+1+1)/1.2', 8 / 1.2)).flags).toEqual([
			'item_out_of_range'
		]);
		expect(parseGradeCell('self', f('=(0+3+3+3)/1.2', 7.5)).flags).toEqual(['item_out_of_range']);
		expect(parseGradeCell('self', f('=13/1.2', 10.83)).grade).toBeNull(); // above 10: no grade
		expect(parseGradeCell('self', f('=21/2', 10.5)).grade).toBeNull();
	});

	it('flags a formula it does not know and keeps the cached value', () => {
		const result = parseGradeCell('self', f('=AVERAGE(A1:A3)', 7.2));
		expect(result.grade).toMatchObject({ score10: 7.2, formVersion: null });
		expect(result.flags).toEqual(['formula_unrecognised']);
		expect(parseGradeCell('self', f('=AVERAGE(A1:A3)', null)).grade).toBeNull();
	});

	it('flags a formula whose result differs from the cached value, keeps the cached score, drops the form data', () => {
		const result = parseGradeCell('self', f('=9/1.2', 8));
		expect(result.flags).toEqual(['formula_cached_differs']);
		expect(result.grade).toEqual({
			score10: 8,
			formVersion: null,
			itemScores: null,
			rawTotal: null,
			rawMax: null
		});
		// Rounding noise is not a difference.
		expect(parseGradeCell('self', f('=9/1.2', 7.5004)).flags).toEqual([]);
	});
});

describe('what is not a grade gives no grade and never a 0', () => {
	it.each([
		['empty', typed(null)],
		['an empty text', typed('')],
		['a blank text', typed('   ')],
		['no cell at all', null]
	])('%s: no grade and no flag', (_label, cell) => {
		expect(parseGradeCell('self', cell)).toEqual({ grade: null, flags: [] });
	});

	it.each([
		['a typed 0', typed(0), 'grade_out_of_range'],
		['a typed 11', typed(11), 'grade_out_of_range'],
		['a negative number', typed(-3), 'grade_out_of_range'],
		['a typed 0.5', typed(0.5), 'grade_out_of_range'],
		['text', typed('n.v.t.'), 'grade_not_a_number'],
		['a formula that gives 0', f('=0/1.2', 0), 'grade_out_of_range'],
		['an error value', { formula: '=1/0', value: null, error: '#DIV/0!' }, 'grade_error']
	])('%s: no grade, flagged', (_label, cell, flag) => {
		const result = parseGradeCell('self', cell);
		expect(result.grade).toBeNull();
		expect(result.flags).toContain(flag);
	});

	it('accepts 1 and 10 as the ends of the scale', () => {
		expect(parseGradeCell('self', typed(1)).grade?.score10).toBe(1);
		expect(parseGradeCell('self', typed(10)).grade?.score10).toBe(10);
	});

	it('knows the five grade columns of the sheet', () => {
		expect([...SHEET_GRADE_SOURCES]).toEqual([
			'self',
			'partner',
			'coach',
			'home_team',
			'away_team'
		]);
	});
});
