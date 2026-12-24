import { describe, expect, it } from 'vitest';
import { csvField, toCsv, type ExportValue } from '../../src/lib/server/export/csv';
import { createZipWriter, ZIP_MAX_ENTRIES } from '../../src/lib/server/export/zip';
import { openZip } from '../../src/lib/server/import/xlsx/zip';
import { parseCsv } from '../helpers/csv';

describe('CSV of the export', () => {
	it('keeps NULL (empty field) and the empty string ("") apart', () => {
		expect(csvField(null)).toBe('');
		expect(csvField('')).toBe('""');
		expect(csvField(0)).toBe('0');
	});

	it('round-trips commas, quotes, line ends, non-ASCII text and NULL', () => {
		const columns = ['a', 'b', 'c'];
		const rows: Record<string, ExportValue>[] = [
			{ a: 'x,y', b: 'say "hi"', c: 'één ✓ Ünal' },
			{ a: 'line\nbreak', b: 'cr\r\nlf', c: null },
			{ a: '', b: null, c: '=1+1' }
		];
		expect(parseCsv(toCsv(columns, rows))).toEqual([
			columns,
			...rows.map((row) => columns.map((column) => row[column]))
		]);
	});

	it('writes a header only for an empty table, without a BOM', () => {
		expect(toCsv(['id', 'name'], [])).toBe('id,name\r\n');
	});
});

describe('the ZIP writer', () => {
	const at = new Date('2026-12-24T10:20:30.000Z');

	it('writes what the bounded reader of the app reads back, with sizes and CRC checked', () => {
		const zip = createZipWriter(at);
		const files: [string, Buffer, boolean][] = [
			['a.csv', Buffer.from('id\r\n'.repeat(500)), false],
			['empty.txt', Buffer.alloc(0), false],
			['map/naam é.txt', Buffer.from('één'), false],
			['attachments/stored.bin', Buffer.from([0, 1, 2, 255]), true]
		];
		const chunks = files.flatMap(([name, data, store]) => zip.entry(name, data, { store }));
		const archive = openZip(Buffer.concat([...chunks, zip.finish()]));

		expect(archive.names()).toEqual(files.map(([name]) => name));
		for (const [name, data] of files) expect(archive.read(name)?.equals(data), name).toBe(true);
	});

	it('refuses more files than a ZIP without ZIP64 can hold', () => {
		const zip = createZipWriter(at);
		const empty = Buffer.alloc(0);
		for (let n = 0; n < ZIP_MAX_ENTRIES; n++) zip.entry(`${n}`, empty, { store: true });
		expect(() => zip.entry('one-more', empty)).toThrow(/Too many files/);
	});

	it('refuses a name that is too long, and anything after finish', () => {
		const zip = createZipWriter(at);
		expect(() => zip.entry('x'.repeat(70_000), Buffer.alloc(0))).toThrow(/Too large/);
		zip.finish();
		expect(() => zip.entry('late', Buffer.alloc(0))).toThrow(/finished/);
	});
});
