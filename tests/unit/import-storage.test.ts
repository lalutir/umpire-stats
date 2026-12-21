import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	attachmentsDir,
	safeFilename,
	sha256Hex,
	storedPathFor,
	storeOriginal
} from '../../src/lib/server/import/storage';
import { MAX_TOTAL_BYTES } from '../../src/lib/server/import/limits';
import { resolve } from 'node:path';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'knhb-store-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const bytes = new TextEncoder().encode('%PDF-1.4 test');

describe('storeOriginal', () => {
	it('stores the file under its hash and returns the relative path', () => {
		const sha = sha256Hex(bytes);
		const path = storeOriginal(dir, sha, bytes);
		expect(path).toBe(`pdf/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}.pdf`);
		expect(readFileSync(join(dir, path))).toEqual(Buffer.from(bytes));
	});

	it('leaves a file that is already there alone', () => {
		const sha = sha256Hex(bytes);
		const path = storeOriginal(dir, sha, bytes);
		expect(storeOriginal(dir, sha, bytes)).toBe(path);
	});

	it('stores a spreadsheet under xlsx/ab/cd/<sha256>.xlsx, next to the PDFs', () => {
		const sheet = new TextEncoder().encode('PK-sheet');
		const sha = sha256Hex(sheet);
		const path = storeOriginal(dir, sha, sheet, 'xlsx');
		expect(path).toBe(`xlsx/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}.xlsx`);
		expect(readFileSync(join(dir, path))).toEqual(Buffer.from(sheet));
	});

	it('refuses to overwrite a stored file of another size: the store is damaged', () => {
		const sha = sha256Hex(bytes);
		const path = storeOriginal(dir, sha, bytes);
		writeFileSync(join(dir, path), 'short');
		expect(() => storeOriginal(dir, sha, bytes)).toThrow(/does not match/);
	});
});

describe('storedPathFor', () => {
	it('defaults to the PDF folder and only knows pdf and xlsx', () => {
		const sha = 'a'.repeat(64);
		expect(storedPathFor(sha)).toBe(`pdf/aa/aa/${sha}.pdf`);
		expect(storedPathFor(sha, 'xlsx')).toBe(`xlsx/aa/aa/${sha}.xlsx`);
	});

	it.each(['', 'abc', '../../etc/passwd', `${'a'.repeat(63)}/`, 'A'.repeat(64)])(
		'refuses %j: only 64 lower-case hex digits make a path',
		(value) => {
			expect(() => storedPathFor(value)).toThrow();
		}
	);
});

describe('safeFilename', () => {
	it('keeps the last path segment and drops control characters', () => {
		expect(safeFilename('C:\\Users\\x\\form.pdf')).toBe('form.pdf');
		expect(safeFilename('../../etc/passwd')).toBe('passwd');
		expect(safeFilename('a\u0000b\nc.pdf')).toBe('abc.pdf');
		expect(safeFilename('')).toBe('bestand.pdf');
		expect(safeFilename('x'.repeat(500))).toHaveLength(200);
	});

	it('takes the fallback name of the caller (a spreadsheet is not bestand.pdf)', () => {
		expect(safeFilename('', 'bestand.xlsx')).toBe('bestand.xlsx');
		expect(safeFilename('  ', 'bestand.xlsx')).toBe('bestand.xlsx');
		expect(safeFilename('stand.xlsx', 'bestand.xlsx')).toBe('stand.xlsx');
	});
});

describe('attachmentsDir', () => {
	it('is ATTACHMENTS_DIR, or a folder next to the database', () => {
		expect(attachmentsDir({ ATTACHMENTS_DIR: '/data/files' })).toBe('/data/files');
		expect(attachmentsDir({ DATABASE_PATH: '/data/app.db' }).replaceAll('\\', '/')).toMatch(
			/\/data\/attachments$/
		);
	});
});

describe('the request body limit of the deployment', () => {
	function megabytes(text: string): number {
		const match = /^(\d+)M$/.exec(text.trim());
		if (!match) throw new Error(`not a size in M: ${text}`);
		return Number(match[1]) * 1024 * 1024;
	}

	it('is larger than the largest upload, in the Dockerfile and in docker-compose.yml', () => {
		const root = resolve(import.meta.dirname, '../..');
		const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
		const compose = readFileSync(join(root, 'deploy/docker-compose.yml'), 'utf8');
		const fromDockerfile = /BODY_SIZE_LIMIT=(\S+)/.exec(dockerfile)?.[1];
		const fromCompose = /BODY_SIZE_LIMIT:\s*(\S+)/.exec(compose)?.[1];
		expect(fromDockerfile).toBeDefined();
		expect(fromCompose).toBeDefined();
		expect(megabytes(fromDockerfile!)).toBeGreaterThan(MAX_TOTAL_BYTES);
		expect(megabytes(fromCompose!)).toBeGreaterThan(MAX_TOTAL_BYTES);
		expect(dockerfile).toMatch(/ATTACHMENTS_DIR=\/data\/attachments/);
		expect(compose).toMatch(/ATTACHMENTS_DIR:\s*\/data\/attachments/);
	});
});
