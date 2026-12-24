import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupKeepDays, createBackup, startBackups } from '../../src/lib/server/backup';
import { runBackupCli } from '../../src/lib/server/backup-cli';
import { migrateDatabase, openDatabase, type AppDatabase } from '../../src/lib/server/db/client';
import { MIGRATIONS_FOLDER, rawInsert } from '../helpers/test-db';

let dir: string;
let file: string;
let backups: string;
const open: AppDatabase[] = [];

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'knhb-backup-'));
	file = join(dir, 'app.db');
	backups = join(dir, 'backups');
});
afterEach(() => {
	vi.useRealTimers();
	for (const db of open.splice(0)) if (db.$client.open) db.$client.close();
	rmSync(dir, { recursive: true, force: true });
});

function database(path = file): AppDatabase {
	const db = openDatabase(path);
	open.push(db);
	migrateDatabase(db, MIGRATIONS_FOLDER);
	return db;
}

const addSeason = (db: AppDatabase, label: string) => rawInsert(db.$client, 'season', { label });

function seasons(path: string): string[] {
	const sqlite = new Database(path);
	try {
		return (
			sqlite.prepare('SELECT label FROM season ORDER BY label').all() as { label: string }[]
		).map((row) => row.label);
	} finally {
		sqlite.close();
	}
}

const at = (iso: string) => () => new Date(iso);

describe('BACKUP_KEEP_DAYS', () => {
	it('defaults to 14 and accepts a positive whole number', () => {
		expect(backupKeepDays({})).toBe(14);
		expect(backupKeepDays({ BACKUP_KEEP_DAYS: '' })).toBe(14);
		expect(backupKeepDays({ BACKUP_KEEP_DAYS: '30' })).toBe(30);
	});

	it.each(['0', '-1', '1.5', 'two', '1e3'])('refuses "%s"', (value) => {
		expect(() => backupKeepDays({ BACKUP_KEEP_DAYS: value })).toThrow(/BACKUP_KEEP_DAYS/);
	});
});

describe('the daily snapshot', () => {
	it('is created at start-up when the one of today is missing, named by Amsterdam date', () => {
		const db = database();
		addSeason(db, '2026-2027');
		// 23:30 UTC on 1 January is 2 January in Amsterdam
		const stop = startBackups(db.$client, {}, { now: at('2027-01-01T23:30:00Z') });
		stop();
		expect(readdirSync(backups)).toEqual(['knhb-2027-01-02.db']);
		expect(seasons(join(backups, 'knhb-2027-01-02.db'))).toEqual(['2026-2027']);
	});

	it('is written once per day, and again on the next day at a later check', () => {
		vi.useFakeTimers({ now: new Date('2027-01-02T10:00:00Z') });
		const db = database();
		const stop = startBackups(db.$client, {});
		addSeason(db, '2026-2027');
		vi.advanceTimersByTime(3 * 3_600_000);
		expect(readdirSync(backups)).toEqual(['knhb-2027-01-02.db']);
		expect(seasons(join(backups, 'knhb-2027-01-02.db'))).toEqual([]);

		vi.advanceTimersByTime(24 * 3_600_000);
		expect(readdirSync(backups)).toEqual(['knhb-2027-01-02.db', 'knhb-2027-01-03.db']);
		expect(seasons(join(backups, 'knhb-2027-01-03.db'))).toEqual(['2026-2027']);
		stop();
	});

	it('keeps the newest 14 and never touches other files', () => {
		const db = database();
		mkdirSync(backups);
		const others = [
			'pre-migrate-v1-2026-01-01.db',
			'pre-restore-20260101T000000000Z.db',
			'knhb-2026-01-01.db.gz',
			'my-own-copy.db'
		];
		for (const name of others) writeFileSync(join(backups, name), 'keep');
		for (let day = 1; day <= 20; day++) {
			createBackup(db.$client, 14, new Date(Date.UTC(2027, 0, day, 12)));
		}
		const names = readdirSync(backups);
		const snapshots = names.filter((name) => /^knhb-\d{4}-\d{2}-\d{2}\.db$/.test(name)).sort();
		expect(snapshots).toHaveLength(14);
		expect(snapshots[0]).toBe('knhb-2027-01-07.db');
		expect(snapshots.at(-1)).toBe('knhb-2027-01-20.db');
		expect(names).toEqual(expect.arrayContaining(others));
		expect(names).toHaveLength(14 + others.length);
	});

	it('removes the temporary file of an interrupted snapshot, but not one just written', () => {
		const db = database();
		mkdirSync(backups);
		const stale = 'knhb-2027-01-01.db.123.tmp';
		const fresh = 'knhb-2027-01-02.db.456.tmp';
		for (const name of [stale, fresh]) writeFileSync(join(backups, name), 'half');
		const hoursAgo = new Date(Date.now() - 2 * 3_600_000);
		utimesSync(join(backups, stale), hoursAgo, hoursAgo);

		createBackup(db.$client, 14, new Date('2027-01-03T12:00:00Z'));

		expect(readdirSync(backups).sort()).toEqual(['knhb-2027-01-03.db', fresh].sort());
	});

	it('logs a failure and does not stop the app', () => {
		const db = database();
		writeFileSync(backups, 'a file where the folder belongs');
		const log = vi.fn();
		const stop = startBackups(db.$client, {}, { log });
		stop();
		expect(log).toHaveBeenCalledWith(expect.stringContaining('Database backup failed'));
	});
});

describe('the backup commands', () => {
	const run = (argv: string[], now = new Date('2027-03-01T12:00:00Z')) => {
		const out: string[] = [];
		const err: string[] = [];
		const code = runBackupCli({
			argv,
			env: { DATABASE_PATH: file },
			out: (line) => out.push(line),
			err: (line) => err.push(line),
			migrationsFolder: MIGRATIONS_FOLDER,
			now
		});
		return { code, out: out.join('\n'), err: err.join('\n') };
	};

	/** A database holding season 2026-2027 with a snapshot of that state, then changed. */
	function changedSinceSnapshot(): { db: AppDatabase; snapshot: string } {
		const db = database();
		addSeason(db, '2026-2027');
		expect(run(['backup']).code).toBe(0);
		addSeason(db, '2027-2028');
		return { db, snapshot: join(backups, 'knhb-2027-03-01.db') };
	}

	const preRestores = () =>
		readdirSync(backups).filter((name) => /^pre-restore-\w+\.db$/.test(name));

	it('backup writes a readable snapshot of the running database', () => {
		const { snapshot } = changedSinceSnapshot();
		expect(seasons(snapshot)).toEqual(['2026-2027']);
	});

	it('restore keeps the current database, clears stale WAL files and puts the backup back', () => {
		const { db, snapshot } = changedSinceSnapshot();
		db.$client.close();
		writeFileSync(`${file}-wal`, '');
		writeFileSync(`${file}-shm`, 'stale');

		const result = run(['restore', snapshot]);

		expect(result.code, result.err).toBe(0);
		expect(existsSync(`${file}-wal`)).toBe(false);
		expect(existsSync(`${file}-shm`)).toBe(false);
		expect(seasons(file)).toEqual(['2026-2027']);
		expect(preRestores()).toHaveLength(1);
		expect(seasons(join(backups, preRestores()[0]))).toEqual(['2026-2027', '2027-2028']);
		expect(result.out).toContain(preRestores()[0]);
		expect(readdirSync(dir).filter((name) => name.includes('restore.tmp'))).toEqual([]);
	});

	it('restores onto a server that has no database yet', () => {
		const { db, snapshot } = changedSinceSnapshot();
		db.$client.close();
		for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });

		const result = run(['restore', snapshot]);

		expect(result.code, result.err).toBe(0);
		expect(seasons(file)).toEqual(['2026-2027']);
		expect(preRestores()).toEqual([]);
		expect(result.out).not.toContain('vorige database');
	});

	it('leaves the restored database writable when the backup file is read-only', () => {
		const { db, snapshot } = changedSinceSnapshot();
		db.$client.close();
		chmodSync(snapshot, 0o444);

		const result = run(['restore', snapshot]);

		expect(result.code, result.err).toBe(0);
		expect(statSync(file).mode & 0o200).toBe(0o200);
	});

	it('restores over a damaged database, moving its files aside unchanged', () => {
		const { db, snapshot } = changedSinceSnapshot();
		db.$client.close();
		const damaged = Buffer.from('this is not a database any more'.repeat(200));
		writeFileSync(file, damaged);

		const result = run(['restore', snapshot]);

		expect(result.code, result.err).toBe(0);
		expect(seasons(file)).toEqual(['2026-2027']);
		expect(readFileSync(join(backups, preRestores()[0])).equals(damaged)).toBe(true);
	});

	it('refuses while the database is open elsewhere (the app is running)', () => {
		const { db, snapshot } = changedSinceSnapshot();

		const result = run(['restore', snapshot]);

		expect(result.code).toBe(1);
		expect(result.err).toMatch(/stop eerst de app/);
		expect(db.$client.prepare('SELECT count(*) AS n FROM season').get()).toEqual({ n: 2 });
		expect(preRestores()).toEqual([]);
	});

	it.each([
		[
			'is not a database',
			(path: string) => writeFileSync(path, 'nonsense'.repeat(100)),
			/kan niet worden gelezen/
		],
		[
			'belongs to something else',
			(path: string) => {
				const other = new Database(path);
				other.exec('CREATE TABLE __drizzle_migrations (created_at numeric)');
				other.close();
			},
			/Geen database van deze app/
		],
		[
			'comes from a newer version',
			(path: string) => {
				database().$client.prepare('VACUUM INTO ?').run(path);
				const newer = new Database(path);
				newer.prepare('UPDATE __drizzle_migrations SET created_at = created_at + 1e12').run();
				newer.close();
			},
			/nieuwere versie/
		],
		['does not exist', () => {}, /niet gevonden/]
	])('rejects a file that %s and leaves the database alone', (_name, make, message) => {
		const db = database();
		addSeason(db, '2026-2027');
		const source = join(dir, 'candidate.db');
		make(source);
		for (const handle of open) if (handle.$client.open) handle.$client.close();

		const result = run(['restore', source]);

		expect(result.code).toBe(1);
		expect(result.err).toMatch(message);
		expect(seasons(file)).toEqual(['2026-2027']);
		expect(existsSync(`${file}.restore.tmp`)).toBe(false);
	});

	it('rejects a copy that still has its -wal file, and the database itself', () => {
		const { db, snapshot } = changedSinceSnapshot();
		db.$client.close();
		writeFileSync(`${snapshot}-wal`, 'uncommitted pages');

		expect(run(['restore', snapshot])).toMatchObject({
			code: 1,
			err: expect.stringMatching(/geen volledige kopie/)
		});
		expect(run(['restore', file])).toMatchObject({
			code: 1,
			err: expect.stringMatching(/de database zelf/)
		});
		expect(seasons(file)).toEqual(['2026-2027', '2027-2028']);
		expect(preRestores()).toEqual([]);
	});

	it('does not create a database for backup, and explains wrong usage', () => {
		expect(run(['backup'])).toMatchObject({ code: 1, err: expect.stringMatching(/Geen database/) });
		expect(existsSync(file)).toBe(false);
		for (const argv of [[], ['restore'], ['backup', 'extra'], ['prune']]) {
			expect(run(argv), argv.join(' ')).toMatchObject({
				code: 2,
				err: expect.stringContaining('Gebruik')
			});
		}
	});
});
