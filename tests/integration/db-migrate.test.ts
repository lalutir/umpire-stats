import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// `npm run db:migrate` on a fresh checkout, against a database file in a temp directory. It must
// never touch ./data (the owner's real database) or change the committed ./drizzle folder.
const root = resolve(import.meta.dirname, '../..');
const drizzleKit = resolve(root, 'node_modules/drizzle-kit/bin.cjs');
const journalPath = resolve(root, 'drizzle/meta/_journal.json');

let workDir: string;
let databaseFile: string;
let journalBefore: string;

function migrate() {
	return spawnSync(process.execPath, [drizzleKit, 'migrate'], {
		cwd: root,
		env: { ...process.env, DATABASE_PATH: databaseFile },
		encoding: 'utf8',
		timeout: 90_000
	});
}

beforeAll(() => {
	workDir = mkdtempSync(join(tmpdir(), 'knhb-db-migrate-'));
	databaseFile = join(workDir, 'test.db');
	journalBefore = readFileSync(journalPath, 'utf8');
});

afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
});

describe('npm run db:migrate (drizzle-kit migrate)', () => {
	it('succeeds on a fresh database and creates the file at DATABASE_PATH', () => {
		expect(existsSync(databaseFile)).toBe(false);

		const result = migrate();

		expect(result.status, result.stdout + result.stderr).toBe(0);
		expect(existsSync(databaseFile)).toBe(true);
		const db = new Database(databaseFile, { readonly: true });
		try {
			expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		} finally {
			db.close();
		}
	}, 120_000);

	it('can be run again (idempotent) and keeps the database valid', () => {
		const result = migrate();

		expect(result.status, result.stdout + result.stderr).toBe(0);
		const db = new Database(databaseFile, { readonly: true });
		try {
			expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		} finally {
			db.close();
		}
	}, 120_000);

	it('leaves the committed migrations folder untouched', () => {
		expect(readFileSync(journalPath, 'utf8')).toBe(journalBefore);
	});

	it('has an empty journal: the scaffold ships no tables yet', () => {
		const journal = JSON.parse(journalBefore) as { dialect: string; entries: unknown[] };
		expect(journal.dialect).toBe('sqlite');
		expect(journal.entries).toEqual([]);
	});
});
