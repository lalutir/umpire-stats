import { describe, expect, it } from 'vitest';
import { MAX_XLSX_CELL_CHARS } from '../../src/lib/server/import/limits';
import { ExcelUploadError, type UploadErrorCode } from '../../src/lib/server/import/xlsx/errors';
import {
	columnName,
	columnNumber,
	parseRef,
	readWorkbook,
	shiftFormula,
	type XlsxSheet
} from '../../src/lib/server/import/xlsx/read';
import { buildXlsx, buildZip, calc, formula, type SheetInput } from '../helpers/xlsx';

function codeOf(fn: () => unknown): UploadErrorCode | 'no error' {
	try {
		fn();
		return 'no error';
	} catch (error) {
		if (error instanceof ExcelUploadError) return error.code;
		throw error;
	}
}

function cell(sheet: XlsxSheet, ref: string) {
	for (const row of sheet.rows) {
		const found = row.cells.find((candidate) => candidate.ref === ref);
		if (found) return found;
	}
	return undefined;
}

const SHEET: SheetInput = {
	name: 'Nationaal',
	rows: [
		['#', 'Cijfer', 'Zelf', 'Collega2'],
		['2024/2025'],
		[1, formula('=AVERAGE(C3:C3)', 7.5), formula('=9/1.2'), 'Jan Jansen'],
		[2, 8, { f: '(3+4+4+3)/2', v: 7 }, 'Piet  Pietersen ']
	]
};

describe('readWorkbook', () => {
	it('returns the cached value and the formula text of every cell', () => {
		const book = readWorkbook(buildXlsx([SHEET]));
		expect(book.sheets.map((sheet) => sheet.name)).toEqual(['Nationaal']);
		const sheet = book.sheets[0];
		expect(sheet.rows.map((row) => row.rowNo)).toEqual([1, 2, 3, 4]);

		expect(cell(sheet, 'A1')).toMatchObject({ value: '#', formula: null });
		expect(cell(sheet, 'A2')).toMatchObject({ value: '2024/2025', formula: null });
		expect(cell(sheet, 'A3')).toMatchObject({ value: 1, formula: null });
		expect(cell(sheet, 'B3')).toMatchObject({ value: 7.5, formula: '=AVERAGE(C3:C3)' });
		expect(cell(sheet, 'C3')).toMatchObject({ value: 7.5, formula: '=9/1.2' });
		expect(cell(sheet, 'C4')).toMatchObject({ value: 7, formula: '=(3+4+4+3)/2' });
		// Text is not trimmed or cleaned here: that is the importer's job, and the raw row keeps it.
		expect(cell(sheet, 'D4')?.value).toBe('Piet  Pietersen ');
	});

	it('reads several sheets in the order of the workbook', () => {
		const book = readWorkbook(
			buildXlsx([
				{ name: 'Nationaal', rows: [['a']] },
				{ name: 'Internationaal', rows: [['b']] },
				{ name: 'Totaal nationaal', rows: [['c']] }
			])
		);
		expect(book.sheets.map((sheet) => sheet.name)).toEqual([
			'Nationaal',
			'Internationaal',
			'Totaal nationaal'
		]);
	});

	it('leaves out empty cells and empty rows, and keeps the column of each cell', () => {
		const book = readWorkbook(
			buildXlsx([{ name: 'S', rows: [[null, 'b', null, 'd'], null, [], ['x']] }])
		);
		const sheet = book.sheets[0];
		expect(sheet.rows.map((row) => row.rowNo)).toEqual([1, 4]);
		expect(sheet.rows[0].cells.map((entry) => [entry.ref, entry.col])).toEqual([
			['B1', 2],
			['D1', 4]
		]);
	});

	it('reads inline strings, rich text shared strings and prefixed element names alike', () => {
		const rows = [['Zoë', 'a & b < c', 5, true]];
		for (const options of [{}, { inlineStrings: true }, { richText: true }, { prefix: 'x' }]) {
			const sheet = readWorkbook(buildXlsx([{ name: 'S', rows }], options)).sheets[0];
			expect(cell(sheet, 'A1')?.value, JSON.stringify(options)).toBe('Zoë');
			expect(cell(sheet, 'B1')?.value, JSON.stringify(options)).toBe('a & b < c');
			expect(cell(sheet, 'C1')?.value).toBe(5);
			expect(cell(sheet, 'D1')?.value).toBe(true);
		}
	});

	it('does not read the phonetic runs of a rich text string', () => {
		const sheet = readWorkbook(buildXlsx([{ name: 'S', rows: [['Hockey']] }], { richText: true }))
			.sheets[0];
		expect(cell(sheet, 'A1')?.value).toBe('Hockey');
	});

	it('keeps leading and trailing spaces of a text', () => {
		const sheet = readWorkbook(buildXlsx([{ name: 'S', rows: [['Canada ', ' x']] }])).sheets[0];
		expect(cell(sheet, 'A1')?.value).toBe('Canada ');
		expect(cell(sheet, 'B1')?.value).toBe(' x');
	});

	it('reads a formula with a text result, an error result and a formula without a cached value', () => {
		const sheet = readWorkbook(
			buildXlsx([
				{
					name: 'S',
					rows: [
						[{ f: 'CONCATENATE("a","b")', v: 'ab' }, { error: '#DIV/0!', f: '1/0' }, { f: '2+3' }]
					]
				}
			])
		).sheets[0];
		expect(cell(sheet, 'A1')).toMatchObject({ value: 'ab', formula: '=CONCATENATE("a","b")' });
		expect(cell(sheet, 'B1')).toMatchObject({ value: null, error: '#DIV/0!', formula: '=1/0' });
		expect(cell(sheet, 'C1')).toMatchObject({ value: null, formula: '=2+3', error: null });
	});

	it('gives the dependents of a shared formula the master formula shifted to their own cell', () => {
		const sheet = readWorkbook(
			buildXlsx([
				{
					name: 'S',
					rows: [
						null,
						null,
						[1, 2, 3, { f: 'AVERAGE(B3:C3)+$A$1', v: 2.5, shared: { si: 0, ref: 'D3:D5' } }],
						[4, 5, 6, { v: 5.5, shared: { si: 0 } }],
						[7, 8, 9, { v: 8.5, shared: { si: 0 } }]
					]
				}
			])
		).sheets[0];
		expect(cell(sheet, 'D3')?.formula).toBe('=AVERAGE(B3:C3)+$A$1');
		expect(cell(sheet, 'D4')?.formula).toBe('=AVERAGE(B4:C4)+$A$1');
		expect(cell(sheet, 'D5')?.formula).toBe('=AVERAGE(B5:C5)+$A$1');
		expect(cell(sheet, 'D5')?.value).toBe(8.5);
	});

	it('cuts a text, a formula and a shared formula at the cell limit while it reads them', () => {
		const long = 'x'.repeat(MAX_XLSX_CELL_CHARS * 3);
		const sheet = readWorkbook(
			buildXlsx([
				{
					name: 'S',
					rows: [
						[long, { f: `A1&"${long}"`, v: 'ab' }],
						[
							{ f: `A1&"${long}"`, v: 'ab', shared: { si: 0, ref: 'A2:C2' } },
							1,
							{ v: 2, shared: { si: 0 } }
						]
					]
				}
			])
		).sheets[0];
		expect(cell(sheet, 'A1')?.value).toBe('x'.repeat(MAX_XLSX_CELL_CHARS));
		// The formula keeps its leading '=' and then the first MAX_XLSX_CELL_CHARS characters of its text.
		expect(cell(sheet, 'B1')?.formula).toHaveLength(MAX_XLSX_CELL_CHARS + 1);
		expect(cell(sheet, 'C2')?.formula).toHaveLength(MAX_XLSX_CELL_CHARS + 1);
		expect(cell(sheet, 'C2')?.value).toBe(2);
	});

	it('finds the worksheet through an absolute relationship target', () => {
		const sheet = readWorkbook(buildXlsx([{ name: 'S', rows: [['x']] }], { absoluteTargets: true }))
			.sheets[0];
		expect(cell(sheet, 'A1')?.value).toBe('x');
	});

	it('refuses a DOCTYPE in the workbook, and a macro workbook', () => {
		const rows = [['x']];
		expect(codeOf(() => readWorkbook(buildXlsx([{ name: 'S', rows }], { docType: true })))).toBe(
			'doctype'
		);
		expect(codeOf(() => readWorkbook(buildXlsx([{ name: 'S', rows }], { macro: true })))).toBe(
			'macros'
		);
	});

	it('refuses a file that is not an .xlsx, with a code and not the parser text', () => {
		expect(codeOf(() => readWorkbook(new TextEncoder().encode('%PDF-1.4 something')))).toBe(
			'not_xlsx'
		);
		expect(codeOf(() => readWorkbook(new Uint8Array(0)))).toBe('not_xlsx');
		// A ZIP that is not a workbook.
		expect(codeOf(() => readWorkbook(buildZip([{ name: 'readme.txt', data: 'hello' }])))).toBe(
			'not_a_workbook'
		);
		// A workbook part that is not XML.
		const broken = buildXlsx([{ name: 'S', rows: [['x']] }], {
			extraEntries: []
		});
		expect(codeOf(() => readWorkbook(broken))).toBe('no error');
		const garbled = buildZip([
			{ name: '[Content_Types].xml', data: '<Types/>' },
			{ name: 'xl/workbook.xml', data: '<workbook><sheets><sheet' }
		]);
		expect(codeOf(() => readWorkbook(garbled))).toBe('xml_invalid');
	});
});

describe('references', () => {
	it('converts column names both ways', () => {
		expect(columnNumber('A')).toBe(1);
		expect(columnNumber('Z')).toBe(26);
		expect(columnNumber('AA')).toBe(27);
		expect(columnNumber('XFD')).toBe(16384);
		expect(columnNumber('')).toBe(0);
		expect(columnNumber('ABCD')).toBe(0);
		for (const n of [1, 2, 26, 27, 52, 53, 702, 703, 16384])
			expect(columnNumber(columnName(n))).toBe(n);
	});

	it('parses a cell reference', () => {
		expect(parseRef('B3')).toEqual({ col: 2, row: 3 });
		expect(parseRef('$AA$10')).toEqual({ col: 27, row: 10 });
		expect(parseRef('A0')).toBeNull();
		expect(parseRef('3B')).toBeNull();
	});

	it('shifts relative references and leaves anchored ones, strings and function names alone', () => {
		expect(shiftFormula('AVERAGE(C3:G3)', 1, 0)).toBe('AVERAGE(C4:G4)');
		expect(shiftFormula('B3+$B$3+B$3+$B3', 2, 1)).toBe('C5+$B$3+C$3+$B5');
		expect(shiftFormula('Nationaal!B3', 1, 0)).toBe('Nationaal!B4');
		expect(shiftFormula("'Totaal nationaal'!C3", 0, 1)).toBe("'Totaal nationaal'!D3");
		expect(shiftFormula('LOG10(B3)', 1, 0)).toBe('LOG10(B4)');
		expect(shiftFormula('"B3"&B3', 1, 0)).toBe('"B3"&B4');
		expect(shiftFormula('B3', 0, 0)).toBe('B3');
		expect(shiftFormula('B1', -1, 0)).toBe('#REF!');
	});
});

describe('the in-code arithmetic of the test helper', () => {
	it('computes cached values the way the sheet does', () => {
		expect(calc('9/1.2')).toBeCloseTo(7.5, 12);
		expect(calc('(5+4+4+4+4)/2.5')).toBeCloseTo(8.4, 12);
		expect(() => calc('process.exit(1)')).toThrow();
	});
});
