import { describe, expect, it } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';
import {
	MAX_XLSX_BYTES,
	MAX_XLSX_COLUMNS,
	MAX_XLSX_ROWS,
	MAX_XLSX_UNCOMPRESSED_BYTES
} from '../../src/lib/server/import/limits';
import { uploadErrorMessage } from '../../src/lib/server/import/excel/messages';
import { UPLOAD_ERROR_CODES, type UploadErrorCode } from '../../src/lib/server/import/xlsx/errors';

// A refused workbook is explained to the owner in Dutch, from a code. These tests keep the codes of
// the readers and the texts in nl.ts in step, and keep parser text and file content off the page.

const texts: Record<string, string> = nl.importExcel.errors;
const WITH_DETAIL: UploadErrorCode[] = ['missing_sheet', 'missing_column'];

describe('the Dutch text of an upload refusal', () => {
	it('has its own text for every code the readers can raise, and no text without a code', () => {
		for (const code of UPLOAD_ERROR_CODES) {
			expect(texts[code], code).toBeTypeOf('string');
			expect(texts[code].length, code).toBeGreaterThan(10);
		}
		const known = new Set<string>([...UPLOAD_ERROR_CODES, 'unknown']);
		expect(Object.keys(texts).filter((key) => !known.has(key))).toEqual([]);
		// No two codes share a sentence: the owner can tell the refusals apart.
		const sentences = UPLOAD_ERROR_CODES.map((code) => texts[code]);
		expect(new Set(sentences).size).toBe(sentences.length);
	});

	it('fills every placeholder, for every code', () => {
		for (const code of UPLOAD_ERROR_CODES) {
			const message = uploadErrorMessage({ code, detail: 'Nationaal' });
			expect(message, code).not.toMatch(/[{}]/);
			expect(message.trim(), code).not.toBe('');
		}
	});

	it('names the sheet or column that is missing, and only there', () => {
		expect(uploadErrorMessage({ code: 'missing_sheet', detail: 'Internationaal' })).toBe(
			'Het blad Internationaal ontbreekt in het bestand.'
		);
		expect(uploadErrorMessage({ code: 'missing_column', detail: 'Collega2' })).toBe(
			'In het bestand ontbreekt een kolom (Collega2).'
		);
		// Nothing a file says about itself reaches the page through any other code.
		for (const code of UPLOAD_ERROR_CODES.filter((entry) => !WITH_DETAIL.includes(entry))) {
			expect(uploadErrorMessage({ code, detail: 'GEHEIME-INHOUD' }), code).not.toContain(
				'GEHEIME-INHOUD'
			);
		}
	});

	it('states the limits that are enforced', () => {
		expect(MAX_XLSX_BYTES).toBe(5 * 1024 * 1024);
		expect(MAX_XLSX_UNCOMPRESSED_BYTES).toBe(50 * 1024 * 1024);
		expect(MAX_XLSX_ROWS).toBe(5000);
		expect(uploadErrorMessage({ code: 'too_large', detail: null })).toContain('5 MB');
		expect(uploadErrorMessage({ code: 'too_big_unpacked', detail: null })).toContain('50 MB');
		expect(uploadErrorMessage({ code: 'too_many_rows', detail: null })).toContain(
			String(MAX_XLSX_ROWS)
		);
		expect(uploadErrorMessage({ code: 'too_many_columns', detail: null })).toContain(
			String(MAX_XLSX_COLUMNS)
		);
	});

	it('answers a code it does not know with the general text, not with the code', () => {
		const message = uploadErrorMessage({
			code: 'from_a_newer_reader' as UploadErrorCode,
			detail: null
		});
		expect(message).toBe(nl.importExcel.errors.unknown);
		expect(message).not.toContain('from_a_newer_reader');
	});

	it('is Dutch: no English refusal text and no code in any sentence', () => {
		for (const code of UPLOAD_ERROR_CODES) {
			const message = uploadErrorMessage({ code, detail: null });
			expect(message, code).not.toContain(code);
			expect(message, code).not.toMatch(/\b(error|invalid|failed|file|the)\b/i);
		}
	});
});
