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

function journalEntries(): Array<{ idx: number; tag: string; when: number }> {
	return (
		JSON.parse(journalBefore) as { entries: Array<{ idx: number; tag: string; when: number }> }
	).entries;
}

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

	it('creates the tables and the append-only triggers', () => {
		const db = new Database(databaseFile, { readonly: true });
		try {
			const names = (type: string) =>
				(
					db
						.prepare(
							`SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name`
						)
						.all(type) as Array<{ name: string }>
				).map((row) => row.name);
			expect(names('table')).toEqual([
				'attachment',
				'audit_log',
				'competition',
				'feedback_entry',
				'feedback_entry_revision',
				'import_row',
				'import_run',
				'match',
				'match_grade',
				'match_note',
				'match_revision',
				'person',
				'person_alias',
				'recovery_code',
				'season',
				'session',
				'team',
				'team_alias',
				'tournament',
				'tournament_day',
				'tournament_day_note',
				'tournament_grade',
				'tournament_note',
				'user',
				'venue',
				'venue_alias'
			]);
			expect(names('trigger')).toEqual([
				'audit_log_no_delete',
				'audit_log_no_replace',
				'audit_log_no_update',
				'feedback_entry_revision_no_delete',
				'feedback_entry_revision_no_replace',
				'feedback_entry_revision_no_update',
				'import_row_no_delete',
				'import_row_no_replace',
				'import_row_raw_immutable',
				'import_run_no_delete',
				'import_run_no_replace',
				'match_revision_no_delete',
				'match_revision_no_replace',
				'match_revision_no_update'
			]);
			const applied = db.prepare('SELECT count(*) AS n FROM "__drizzle_migrations"').get() as {
				n: number;
			};
			expect(applied.n).toBe(journalEntries().length);
		} finally {
			db.close();
		}
	});

	// drizzle's migrator only runs a migration whose `when` is newer than the last one applied, so a
	// migration with an older timestamp is skipped silently on a database that already ran a later one.
	it('has journal timestamps that strictly increase, so no migration is ever skipped', () => {
		const whens = journalEntries().map((entry) => entry.when);
		expect(whens.length).toBeGreaterThanOrEqual(2);
		for (let i = 1; i < whens.length; i += 1)
			expect(whens[i], `entry ${i}`).toBeGreaterThan(whens[i - 1]);
	});

	it('has a committed journal where every entry has its SQL file and snapshot', () => {
		const journal = JSON.parse(journalBefore) as { dialect: string };
		expect(journal.dialect).toBe('sqlite');
		const entries = journalEntries();
		expect(entries.length).toBeGreaterThanOrEqual(3);
		for (const [index, entry] of entries.entries()) {
			expect(entry.idx, entry.tag).toBe(index);
			expect(entry.tag, entry.tag).toMatch(/^\d{4}_[a-z0-9_]+$/);
			expect(existsSync(resolve(root, 'drizzle', `${entry.tag}.sql`)), entry.tag).toBe(true);
			const snapshot = `${entry.tag.slice(0, 4)}_snapshot.json`;
			expect(existsSync(resolve(root, 'drizzle/meta', snapshot)), snapshot).toBe(true);
		}
		// the first migration creates the schema, the second the append-only triggers, the third the auth tables
		expect(readFileSync(resolve(root, 'drizzle', `${entries[0].tag}.sql`), 'utf8')).toContain(
			'CREATE TABLE `match`'
		);
		expect(readFileSync(resolve(root, 'drizzle', `${entries[1].tag}.sql`), 'utf8')).toContain(
			'CREATE TRIGGER'
		);
		expect(readFileSync(resolve(root, 'drizzle', `${entries[2].tag}.sql`), 'utf8')).toContain(
			'CREATE TABLE `user`'
		);
	});
});
