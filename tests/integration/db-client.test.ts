import {
	cpSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../src/lib/server/db/client';
import { copyBeforeMigrating } from '../../src/lib/server/db/snapshot';
import {
	createFileTestDb,
	createTestDb,
	errorText,
	expectConstraint,
	FOREIGN_KEY,
	MIGRATIONS_FOLDER,
	rawInsert,
	TRIGGER,
	type TestDb
} from '../helpers/test-db';

const open: Array<{ close(): void }> = [];
afterEach(() => {
	for (const handle of open.splice(0)) handle.close();
});
const track = <T extends { close(): void }>(handle: T): T => {
	open.push(handle);
	return handle;
};

describe('openDatabase', () => {
	it('uses WAL, enforces foreign keys and sets a busy timeout on a file database', () => {
		const { sqlite } = track(createFileTestDb({ migrate: false }));
		expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
		expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
	});

	it('also works in memory (journal mode stays memory, foreign keys on)', () => {
		const { sqlite } = track(createTestDb());
		expect(sqlite.pragma('journal_mode', { simple: true })).toBe('memory');
		expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
	});

	it('exposes the raw connection as $client', () => {
		const handle = track(createTestDb());
		expect(handle.db.$client).toBe(handle.sqlite);
		expect(handle.sqlite.open).toBe(true);
	});

	it('rejects a row with a dangling foreign key', () => {
		const { sqlite } = track(createTestDb());
		expectConstraint(
			() =>
				rawInsert(sqlite, 'match', {
					season_id: 'does-not-exist',
					scope: 'national'
				}),
			FOREIGN_KEY
		);
	});
});

describe('migrateDatabase', () => {
	it('applies every committed migration, is idempotent, and leaves a valid database', () => {
		const { db, sqlite } = track(createFileTestDb({ migrate: false }));

		migrateDatabase(db, MIGRATIONS_FOLDER);
		const applied = () =>
			(sqlite.prepare('SELECT count(*) AS n FROM "__drizzle_migrations"').get() as { n: number }).n;
		const first = applied();
		expect(first).toBeGreaterThanOrEqual(2);

		migrateDatabase(db, MIGRATIONS_FOLDER);
		expect(applied()).toBe(first);

		expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
		expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
	});

	// Rule 1: a later migration adds to a database that already holds data and never rewrites it.
	// This replays the real upgrade: a database that only ran the first migration gets the second.
	it('upgrades a database that ran only the first migration: data kept, triggers added', () => {
		const dir = mkdtempSync(join(tmpdir(), 'knhb-upgrade-'));
		try {
			const firstOnly = join(dir, 'drizzle');
			cpSync(MIGRATIONS_FOLDER, firstOnly, { recursive: true });
			const journalFile = join(firstOnly, 'meta', '_journal.json');
			const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: unknown[] };
			const total = journal.entries.length;
			expect(total).toBeGreaterThanOrEqual(2);
			journal.entries = journal.entries.slice(0, 1);
			writeFileSync(journalFile, JSON.stringify(journal));

			const { db, sqlite } = track(createFileTestDb({ migrate: false }));
			migrateDatabase(db, firstOnly);
			const applied = () =>
				(sqlite.prepare('SELECT count(*) AS n FROM "__drizzle_migrations"').get() as { n: number })
					.n;
			expect(applied()).toBe(1);
			const triggers = () =>
				(
					sqlite
						.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'trigger'")
						.get() as {
						n: number;
					}
				).n;
			expect(triggers()).toBe(0);

			const seasonId = rawInsert(sqlite, 'season', { label: '2026-2027' });
			const matchId = rawInsert(sqlite, 'match', { season_id: seasonId, scope: 'national' });
			rawInsert(sqlite, 'match_grade', { match_id: matchId, source: 'self', score_10: 8 });
			const auditId = rawInsert(sqlite, 'audit_log', { action: 'test', entity: 'match' });
			// before the second migration an audit row can still be changed: that is what it adds
			sqlite.prepare('UPDATE audit_log SET action = ? WHERE id = ?').run('changed', auditId);

			migrateDatabase(db, MIGRATIONS_FOLDER);

			expect(applied()).toBe(total);
			expect(triggers()).toBeGreaterThan(0);
			for (const [table, rows] of [
				['season', 1],
				['match', 1],
				['match_grade', 1],
				['audit_log', 1]
			] as const) {
				expect(sqlite.prepare(`SELECT count(*) AS n FROM "${table}"`).get(), table).toEqual({
					n: rows
				});
			}
			expect(sqlite.prepare('SELECT action FROM audit_log').get()).toEqual({ action: 'changed' });
			expectConstraint(
				() => sqlite.prepare('UPDATE audit_log SET action = ?').run('again'),
				TRIGGER
			);
			expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
			expect(sqlite.pragma('foreign_key_check')).toEqual([]);
			expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('switches foreign keys back on when a migration fails', () => {
		const { db, sqlite } = track(createFileTestDb({ migrate: false }));
		expect(() => migrateDatabase(db, join(tmpdir(), 'knhb-no-such-migrations-folder'))).toThrow();
		expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
	});
});

describe('the copy made before a migration', () => {
	let workDir = '';
	afterEach(() => rmSync(workDir, { recursive: true, force: true }));

	/** The committed migrations cut after the first one. */
	function firstMigrationOnly(): string {
		workDir = mkdtempSync(join(tmpdir(), 'knhb-premigrate-'));
		const folder = join(workDir, 'drizzle');
		cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
		const journalFile = join(folder, 'meta', '_journal.json');
		const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: unknown[] };
		journal.entries = journal.entries.slice(0, 1);
		writeFileSync(journalFile, JSON.stringify(journal));
		return folder;
	}

	function outdated(): TestDb & { file: string; backups: string } {
		const handle = track(createFileTestDb({ migrate: false }));
		migrateDatabase(handle.db, firstMigrationOnly());
		rawInsert(handle.sqlite, 'season', { label: '2026-2027' });
		return { ...handle, backups: join(dirname(handle.file), 'backups') };
	}

	const applied = (sqlite: TestDb['sqlite']) =>
		(sqlite.prepare('SELECT count(*) AS n FROM "__drizzle_migrations"').get() as { n: number }).n;

	it('is written before pending migrations change an existing database', () => {
		const { db, backups } = outdated();
		migrateDatabase(db, MIGRATIONS_FOLDER);

		const [name, ...others] = readdirSync(backups);
		expect(others).toEqual([]);
		expect(name).toMatch(/^pre-migrate-v1-\d{4}-\d{2}-\d{2}\.db$/);
		const copy = new Database(join(backups, name));
		try {
			expect(applied(copy)).toBe(1);
			expect(copy.prepare('SELECT label FROM season').all()).toEqual([{ label: '2026-2027' }]);
		} finally {
			copy.close();
		}

		// up to date now: nothing more is written
		migrateDatabase(db, MIGRATIONS_FOLDER);
		expect(readdirSync(backups)).toEqual([name]);
	});

	it('is not made for a new database', () => {
		const { db, file } = track(createFileTestDb({ migrate: false }));
		migrateDatabase(db, MIGRATIONS_FOLDER);
		expect(existsSync(join(dirname(file), 'backups'))).toBe(false);
	});

	it('is stored once for the same content, and never overwritten by other content', () => {
		const { sqlite, backups } = outdated();
		const now = new Date('2027-03-01T12:00:00Z');
		const first = copyBeforeMigrating(sqlite, MIGRATIONS_FOLDER, now);
		expect(copyBeforeMigrating(sqlite, MIGRATIONS_FOLDER, now)).toBe(first);
		expect(readdirSync(backups)).toEqual(['pre-migrate-v1-2027-03-01.db']);

		rawInsert(sqlite, 'season', { label: '2027-2028' });
		copyBeforeMigrating(sqlite, MIGRATIONS_FOLDER, now);
		expect(readdirSync(backups)).toEqual([
			'pre-migrate-v1-2027-03-01-2.db',
			'pre-migrate-v1-2027-03-01.db'
		]);
	});

	it('stops the migration, with the database unchanged, when it cannot be written', () => {
		const { db, sqlite, backups } = outdated();
		writeFileSync(backups, 'a file where the folder belongs');

		expect(() => migrateDatabase(db, MIGRATIONS_FOLDER)).toThrow(/database is niet gewijzigd/);

		expect(applied(sqlite)).toBe(1);
		expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
	});
});

// A table-rebuild migration, the way drizzle-kit writes one when a CHECK or a foreign key of an
// existing table changes: copy into __new_x, DROP TABLE x, rename. `season` is referenced by other
// tables with ON DELETE RESTRICT, so the DROP only works with foreign keys off.
describe('rebuilding a referenced table (synthetic migration)', () => {
	const rebuildSql = [
		'PRAGMA foreign_keys=OFF;',
		'--> statement-breakpoint',
		'CREATE TABLE `__new_season` (',
		'\t`id` text PRIMARY KEY NOT NULL,',
		"\t`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,",
		"\t`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,",
		'\t`deleted_at` text,',
		'\t`label` text NOT NULL,',
		'\t`start_date` text,',
		'\t`end_date` text,',
		'\t`remark` text',
		');',
		'--> statement-breakpoint',
		'INSERT INTO `__new_season`(`id`, `created_at`, `updated_at`, `deleted_at`, `label`, `start_date`, `end_date`) SELECT `id`, `created_at`, `updated_at`, `deleted_at`, `label`, `start_date`, `end_date` FROM `season`;',
		'--> statement-breakpoint',
		'-- allow-destructive: synthetic test rebuild, every row was copied to __new_season above',
		'DROP TABLE `season`;',
		'--> statement-breakpoint',
		'ALTER TABLE `__new_season` RENAME TO `season`;',
		'--> statement-breakpoint',
		'PRAGMA foreign_keys=ON;',
		'--> statement-breakpoint',
		'CREATE UNIQUE INDEX `season_label_unique` ON `season` (`label`);'
	].join('\n');

	let workDir = '';
	afterEach(() => rmSync(workDir, { recursive: true, force: true }));

	function folderWithRebuild(): string {
		workDir = mkdtempSync(join(tmpdir(), 'knhb-rebuild-'));
		const folder = join(workDir, 'drizzle');
		cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
		writeFileSync(join(folder, '0002_rebuild_season.sql'), rebuildSql);
		const journalFile = join(folder, 'meta', '_journal.json');
		const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
			entries: Array<{
				idx: number;
				version: string;
				when: number;
				tag: string;
				breakpoints: boolean;
			}>;
		};
		const last = journal.entries[journal.entries.length - 1];
		journal.entries.push({
			idx: last.idx + 1,
			version: last.version,
			when: last.when + 1000,
			tag: '0002_rebuild_season',
			breakpoints: true
		});
		writeFileSync(journalFile, JSON.stringify(journal));
		return folder;
	}

	function databaseWithRows(): TestDb & { seasonId: string } {
		const handle = track(createFileTestDb());
		const seasonId = rawInsert(handle.sqlite, 'season', { label: '2026-2027' });
		rawInsert(handle.sqlite, 'match', { season_id: seasonId, scope: 'national' });
		return { ...handle, seasonId };
	}

	it('applies through migrateDatabase, keeps every row and ends with foreign keys on', () => {
		const { db, sqlite, seasonId } = databaseWithRows();
		migrateDatabase(db, folderWithRebuild());

		expect(sqlite.prepare('SELECT id, label FROM season').all()).toEqual([
			{ id: seasonId, label: '2026-2027' }
		]);
		expect(sqlite.prepare('SELECT count(*) AS n FROM "match"').get()).toEqual({ n: 1 });
		expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
		expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
		// the rebuilt table has the new column and the foreign key still points at it
		expect(sqlite.prepare('SELECT remark FROM season').all()).toEqual([{ remark: null }]);
		expectConstraint(
			() => rawInsert(sqlite, 'match', { season_id: 'missing', scope: 'national' }),
			FOREIGN_KEY
		);
	});

	it('fails with the plain drizzle migrator, which keeps foreign keys on (why the wrapper exists)', () => {
		const { db, sqlite } = databaseWithRows();
		let error: unknown;
		try {
			migrate(db, { migrationsFolder: folderWithRebuild() });
		} catch (thrown) {
			error = thrown;
		}
		expect(errorText(error)).toContain('FOREIGN KEY constraint failed');
		// the failed migration was rolled back: the season row is still there
		expect(sqlite.prepare('SELECT count(*) AS n FROM season').get()).toEqual({ n: 1 });
	});
});
