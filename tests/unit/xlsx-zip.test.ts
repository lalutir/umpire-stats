import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ExcelUploadError, type UploadErrorCode } from '../../src/lib/server/import/xlsx/errors';
import { openZip } from '../../src/lib/server/import/xlsx/zip';
import { buildZip } from '../helpers/xlsx';

function codeOf(fn: () => unknown): UploadErrorCode | 'no error' {
	try {
		fn();
		return 'no error';
	} catch (error) {
		if (error instanceof ExcelUploadError) return error.code;
		throw error;
	}
}

const text = (buffer: Buffer | null) => buffer?.toString('utf8') ?? null;

describe('the ZIP reader', () => {
	it('reads deflated and stored entries and verifies them', () => {
		const zip = openZip(
			buildZip([
				{ name: 'a.xml', data: '<a>deflated</a>' },
				{ name: 'dir/b.xml', data: '<b>stored</b>', method: 0 }
			])
		);
		expect(zip.names().sort()).toEqual(['a.xml', 'dir/b.xml']);
		expect(text(zip.read('a.xml'))).toBe('<a>deflated</a>');
		expect(text(zip.read('dir/b.xml'))).toBe('<b>stored</b>');
		expect(zip.read('missing.xml')).toBeNull();
	});

	it('reads an empty entry', () => {
		const zip = openZip(buildZip([{ name: 'empty.xml', data: '' }]));
		expect(text(zip.read('empty.xml'))).toBe('');
	});

	it('refuses a file that is not a ZIP, or that is cut off', () => {
		expect(
			codeOf(() => openZip(new TextEncoder().encode('%PDF-1.4 hello world, this is no zip')))
		).toBe('bad_zip');
		const whole = buildZip([{ name: 'a.xml', data: '<a/>' }]);
		expect(codeOf(() => openZip(whole.subarray(0, whole.length - 10)))).toBe('bad_zip');
		expect(codeOf(() => openZip(new Uint8Array(0)))).toBe('bad_zip');
	});

	it('refuses ZIP64 and encrypted entries and unknown compression methods', () => {
		expect(
			codeOf(() => openZip(buildZip([{ name: 'a.xml', data: '<a/>' }], { zip64: true })))
		).toBe('unsupported_zip');
		expect(
			codeOf(() => openZip(buildZip([{ name: 'a.xml', data: '<a/>', zip64Sizes: true }])))
		).toBe('unsupported_zip');
		expect(codeOf(() => openZip(buildZip([{ name: 'a.xml', data: '<a/>', flags: 1 }])))).toBe(
			'unsupported_zip'
		);
		expect(codeOf(() => openZip(buildZip([{ name: 'a.xml', data: '<a/>', method: 12 }])))).toBe(
			'unsupported_zip'
		);
	});

	it.each([
		['a parent folder', '../evil.xml'],
		['an absolute path', '/etc/passwd'],
		['a drive letter', 'C:/windows/x.xml'],
		['a backslash', 'xl\\workbook.xml'],
		['an empty name', '']
	])('refuses an entry with %s in its name', (_label, name) => {
		expect(codeOf(() => openZip(buildZip([{ name, data: '<a/>' }])))).toBe('bad_entry');
	});

	it('refuses two entries with the same name, also when only the case differs', () => {
		expect(
			codeOf(() =>
				openZip(
					buildZip([
						{ name: 'a.xml', data: '1' },
						{ name: 'A.xml', data: '2' }
					])
				)
			)
		).toBe('bad_entry');
	});

	it('refuses more than 200 entries before reading any of them', () => {
		expect(
			codeOf(() => openZip(buildZip([{ name: 'a.xml', data: '<a/>' }], { claimedEntries: 201 })))
		).toBe('too_many_entries');
		const many = Array.from({ length: 201 }, (_, index) => ({
			name: `p${index}.xml`,
			data: '<a/>'
		}));
		expect(codeOf(() => openZip(buildZip(many)))).toBe('too_many_entries');
		const allowed = Array.from({ length: 200 }, (_, index) => ({
			name: `p${index}.xml`,
			data: '<a/>'
		}));
		expect(codeOf(() => openZip(buildZip(allowed)))).toBe('no error');
	});

	it('refuses a declared uncompressed total over 50 MB without inflating anything', () => {
		const sixty = 60 * 1024 * 1024;
		// The entries are tiny; only their headers claim a size. Nothing is inflated to find out.
		const bytes = buildZip([
			{ name: 'a.xml', data: '<a/>', declaredSize: sixty },
			{ name: 'b.xml', data: '<b/>', declaredSize: 1 }
		]);
		expect(codeOf(() => openZip(bytes))).toBe('too_big_unpacked');
		const two = buildZip([
			{ name: 'a.xml', data: '<a/>', declaredSize: 30 * 1024 * 1024 },
			{ name: 'b.xml', data: '<b/>', declaredSize: 30 * 1024 * 1024 }
		]);
		expect(codeOf(() => openZip(two))).toBe('too_big_unpacked');
	});

	it('refuses a macro workbook by its parts', () => {
		expect(codeOf(() => openZip(buildZip([{ name: 'xl/vbaProject.bin', data: 'macro' }])))).toBe(
			'macros'
		);
		expect(
			codeOf(() => openZip(buildZip([{ name: 'xl/macrosheets/sheet1.xml', data: '<a/>' }])))
		).toBe('macros');
	});

	it('stops a real bomb: an entry that inflates to more than it declares', () => {
		const huge = Buffer.alloc(3 * 1024 * 1024); // zeros: a few KB when deflated
		expect(deflateRawSync(huge).length).toBeLessThan(10_000);
		const zip = openZip(buildZip([{ name: 'bomb.xml', data: huge, declaredSize: 100 }]));
		expect(codeOf(() => zip.read('bomb.xml'))).toBe('bad_entry');
	});

	it('refuses an entry whose declared size or CRC is not the real one', () => {
		const lyingSize = openZip(buildZip([{ name: 'a.xml', data: '<a>text</a>', declaredSize: 3 }]));
		expect(codeOf(() => lyingSize.read('a.xml'))).toBe('bad_entry');
		const largerClaim = openZip(
			buildZip([{ name: 'a.xml', data: '<a>text</a>', declaredSize: 5000 }])
		);
		expect(codeOf(() => largerClaim.read('a.xml'))).toBe('bad_entry');
		const badCrc = openZip(buildZip([{ name: 'a.xml', data: '<a>text</a>', declaredCrc: 12345 }]));
		expect(codeOf(() => badCrc.read('a.xml'))).toBe('bad_entry');
		const storedLie = openZip(
			buildZip([{ name: 'a.xml', data: '<a>text</a>', method: 0, declaredSize: 4 }])
		);
		expect(codeOf(() => storedLie.read('a.xml'))).toBe('bad_entry');
	});

	it('refuses a damaged deflate stream', () => {
		const bytes = Buffer.from(
			buildZip([{ name: 'a.xml', data: '<a>some text to deflate</a>'.repeat(20) }])
		);
		// Corrupt the compressed data (it starts after the 30-byte header and the 5-byte name).
		bytes[30 + 5 + 4] ^= 0xff;
		bytes[30 + 5 + 5] ^= 0xff;
		const zip = openZip(bytes);
		expect(codeOf(() => zip.read('a.xml'))).toBe('bad_entry');
	});
});
