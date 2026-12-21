// The upload limits of the Excel importer: one test per limit. A refused file gives a Dutch message,
// stores nothing on disk, and creates no import_run and no match: nothing is parsed or written
// from it (docs/SECURITY.md, uploaded files).

import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createExcelRun } from '../../src/lib/server/import/excel/lifecycle';
import { uploadErrorMessage } from '../../src/lib/server/import/excel/messages';
import {
	MAX_XLSX_BYTES,
	MAX_XLSX_COLUMNS,
	MAX_XLSX_ENTRIES,
	MAX_XLSX_ROWS,
	MAX_XLSX_UNCOMPRESSED_BYTES
} from '../../src/lib/server/import/limits';
import { ExcelUploadError, type UploadErrorCode } from '../../src/lib/server/import/xlsx/errors';
import { nl } from '../../src/lib/i18n/nl';
import {
	internationalSheet,
	nationalSheet,
	smallWorkbook,
	standardWorkbook,
	workbookOf
} from '../helpers/excel-fixture';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import { buildXlsx, type CellInput } from '../helpers/xlsx';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

function refused(name: string, bytes: Uint8Array): ExcelUploadError {
	try {
		createExcelRun(env.ctx, { name, bytes });
	} catch (error) {
		expect(error).toBeInstanceOf(ExcelUploadError);
		return error as ExcelUploadError;
	}
	throw new Error('the upload was accepted');
}

/** Nothing was stored, recorded or imported. */
function expectNothingWritten(): void {
	expect(readdirSync(env.dir)).toEqual([]);
	expect(env.count('import_run')).toBe(0);
	expect(env.count('import_row')).toBe(0);
	expect(env.count('match')).toBe(0);
	expect(env.count('attachment')).toBe(0);
}

/** The error has this code, and its Dutch message is the one in nl.ts (no code or English leaks). */
function expectRefusal(error: ExcelUploadError, code: UploadErrorCode): string {
	expect(error.code).toBe(code);
	const message = uploadErrorMessage(error);
	expect(message).not.toBe(nl.importExcel.errors.unknown);
	expect(message).not.toContain('{');
	expect(message).not.toContain(code);
	expect(message).toMatch(/[a-z]{4,}/i);
	expectNothingWritten();
	return message;
}

describe('what is refused before the workbook is read', () => {
	it('an empty file', () => {
		expectRefusal(refused('sheet.xlsx', new Uint8Array(0)), 'no_file');
	});

	it('a name that is not .xlsx, also when the bytes are a workbook', () => {
		const message = expectRefusal(refused('sheet.xls', standardWorkbook()), 'not_xlsx');
		expect(message).toBe(nl.importExcel.errors.not_xlsx);
		expectRefusal(refused('sheet.pdf', standardWorkbook()), 'not_xlsx');
	});

	it('a file over 5 MB', () => {
		const message = expectRefusal(
			refused('sheet.xlsx', new Uint8Array(MAX_XLSX_BYTES + 1)),
			'too_large'
		);
		expect(message).toContain('5 MB');
	});

	it('a file at exactly the limit is judged by its content, not its size', () => {
		const error = refused('sheet.xlsx', new Uint8Array(MAX_XLSX_BYTES));
		expect(error.code).toBe('not_xlsx');
	});

	it('a file whose bytes do not start with the ZIP signature (a renamed PDF)', () => {
		const bytes = new TextEncoder().encode('%PDF-1.7 this is not a workbook'.repeat(20));
		expectRefusal(refused('sheet.xlsx', bytes), 'not_xlsx');
	});
});

describe('what is refused when the container is opened (before anything is inflated)', () => {
	it('entries that declare more than 50 MB once unpacked', () => {
		const bytes = buildXlsx([{ name: 'Nationaal', rows: [['#']] }], {
			extraEntries: [
				{ name: 'xl/padding.bin', data: 'x', declaredSize: MAX_XLSX_UNCOMPRESSED_BYTES + 1 }
			]
		});
		const message = expectRefusal(refused('sheet.xlsx', bytes), 'too_big_unpacked');
		expect(message).toContain('50 MB');
	});

	it('more than 200 entries in the container', () => {
		const extraEntries = Array.from({ length: MAX_XLSX_ENTRIES + 1 }, (_, index) => ({
			name: `xl/pad/${index}.xml`,
			data: '<a/>'
		}));
		const bytes = buildXlsx([{ name: 'Nationaal', rows: [['#']] }], { extraEntries });
		expectRefusal(refused('sheet.xlsx', bytes), 'too_many_entries');
	});

	it('a workbook with macros', () => {
		const bytes = workbookOf(
			{ national: nationalSheet(), international: internationalSheet(), totals: null },
			{ macro: true }
		);
		expectRefusal(refused('sheet.xlsx', bytes), 'macros');
	});
});

describe('what is refused while the sheets are read', () => {
	const row: CellInput[] = ['#', 'a'];

	it('a sheet with more than 5,000 rows', () => {
		const rows: CellInput[][] = Array.from({ length: MAX_XLSX_ROWS + 1 }, () => row);
		const bytes = buildXlsx([{ name: 'Nationaal', rows }]);
		const message = expectRefusal(refused('sheet.xlsx', bytes), 'too_many_rows');
		expect(message).toContain('5000');
	});

	it('a sheet with more than 60 columns', () => {
		const wide: CellInput[] = Array.from({ length: MAX_XLSX_COLUMNS + 1 }, (_, index) => index);
		const bytes = buildXlsx([{ name: 'Nationaal', rows: [wide] }]);
		const message = expectRefusal(refused('sheet.xlsx', bytes), 'too_many_columns');
		expect(message).toContain('60');
	});

	it('a workbook part with a DOCTYPE', () => {
		const bytes = workbookOf(
			{ national: nationalSheet(), international: internationalSheet(), totals: null },
			{ docType: true }
		);
		expectRefusal(refused('sheet.xlsx', bytes), 'doctype');
	});
});

describe('what is refused when the sheet is not the owner’s', () => {
	it('a workbook without the sheet Nationaal, naming it', () => {
		const bytes = buildXlsx([{ name: 'Blad1', rows: [['#']] }]);
		const error = refused('sheet.xlsx', bytes);
		const message = expectRefusal(error, 'missing_sheet');
		expect(message).toContain('Nationaal');
	});

	it('a data sheet whose header lacks a column, naming it', () => {
		const bytes = smallWorkbook((sheet) => {
			sheet.rows[0] = (sheet.rows[0] ?? []).filter((cell) => cell !== 'Zelf');
			sheet.season('2024/2025').match({ partner: 'Anna Test', self: 8 });
		}, {});
		const message = expectRefusal(refused('sheet.xlsx', bytes), 'missing_column');
		expect(message).toContain('Zelf');
	});

	it('a workbook with the sheets but no match rows', () => {
		const bytes = smallWorkbook(() => {});
		expectRefusal(refused('sheet.xlsx', bytes), 'no_rows');
	});
});

describe('an accepted file is untouched by these checks', () => {
	it('the standard workbook is read and recorded', () => {
		const { runId } = createExcelRun(env.ctx, { name: 'sheet.xlsx', bytes: standardWorkbook() });
		expect(runId).toBeTruthy();
		expect(env.count('import_run')).toBe(1);
		expect(readdirSync(env.dir)).toEqual(['xlsx']);
	});
});
