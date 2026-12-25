// restore:verify on real database files with fictional data.

import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshotInto } from '../../src/lib/server/db/snapshot';
import { runRestoreVerifyCli } from '../../src/lib/server/restore-verify-cli';
import { loadSeed } from '../fixtures/seed';
import { createFileTestDb, rawInsert } from '../helpers/test-db';

let t: ReturnType<typeof createFileTestDb>;
let backup: string;

beforeEach(() => {
	t = createFileTestDb();
	loadSeed(t.db);
	backup = join(dirname(t.file), 'backups', 'knhb-2026-12-24.db');
	snapshotInto(t.sqlite, backup);
});
afterEach(() => t.close());

function verify(argv: string[] = [backup], databaseFile = t.file) {
	const out: string[] = [];
	const err: string[] = [];
	const code = runRestoreVerifyCli({
		argv,
		env: { DATABASE_PATH: databaseFile },
		out: (line) => out.push(line),
		err: (line) => err.push(line)
	});
	return { code, out: out.join('\n'), err: err.join('\n') };
}

/** Runs SQL on a second connection to the backup copy. */
function changeBackup(change: (sqlite: Database.Database) => void) {
	const sqlite = new Database(backup);
	try {
		sqlite.pragma('foreign_keys = OFF');
		change(sqlite);
	} finally {
		sqlite.close();
	}
}

describe('restore:verify', () => {
	it('passes an intact older backup and prints the comparison, changing nothing', () => {
		rawInsert(t.sqlite, 'person', { display_name: 'Test Later', normalized_name: 'test later' });
		const before = readFileSync(backup);
		t.sqlite.pragma('wal_checkpoint(TRUNCATE)');
		const liveBefore = readFileSync(t.file);

		const result = verify();
		expect(result.code, result.err).toBe(0);
		expect(result.out).toContain('integriteitscontrole (integrity_check): ok');
		expect(result.out).toMatch(/person\s+3\s+4\s+ok, 1 nieuwer in live/);
		expect(result.out).toMatch(/match\s+7\s+7\s+ok\n/);
		expect(result.out).toContain('__drizzle_migrations');
		expect(result.out).toMatch(/resultaat: ok$/);
		expect(readFileSync(backup).equals(before)).toBe(true);
		expect(readFileSync(t.file).equals(liveBefore)).toBe(true);
	});

	it('also reads a live database that no other process has open', () => {
		t.sqlite.close();
		expect(verify().code).toBe(0);
	});

	it('fails a table with more rows in the backup than live', () => {
		changeBackup((sqlite) =>
			rawInsert(sqlite, 'person', { display_name: 'Test Extra', normalized_name: 'test extra' })
		);
		const result = verify();
		expect(result.code).toBe(1);
		expect(result.out).toMatch(/person\s+4\s+3\s+MEER RIJEN DAN LIVE/);
		expect(result.out).toMatch(/resultaat: MISLUKT$/);
	});

	it('lists the tournament tables and fails a backup with more days than live', () => {
		for (const table of ['tournament', 'tournament_day', 'tournament_day_note']) {
			expect(verify().out).toMatch(new RegExp(`${table}\\s+0\\s+0\\s+ok`));
		}
		changeBackup((sqlite) =>
			rawInsert(sqlite, 'tournament_day', {
				tournament_id: 'missing',
				day_date: '2026-09-12'
			})
		);
		const result = verify();
		expect(result.code).toBe(1);
		expect(result.out).toMatch(/tournament_day\s+1\s+0\s+MEER RIJEN DAN LIVE/);
	});

	it('lists the feedback tables and fails a backup with more feedback than live', () => {
		expect(verify().out).toMatch(/feedback_entry\s+0\s+0\s+ok/);
		expect(verify().out).toMatch(/feedback_entry_revision\s+0\s+0\s+ok/);
		changeBackup((sqlite) =>
			rawInsert(sqlite, 'feedback_entry', {
				entry_date: '2026-09-12',
				from_kind: 'self',
				type: 'tip',
				text: 'Test'
			})
		);
		const result = verify();
		expect(result.code).toBe(1);
		expect(result.out).toMatch(/feedback_entry\s+1\s+0\s+MEER RIJEN DAN LIVE/);
	});

	it('fails a missing table, on either side', () => {
		changeBackup((sqlite) => sqlite.exec('DROP TABLE venue_alias'));
		expect(verify().out).toMatch(/venue_alias\s+-\s+0\s+ONTBREEKT IN BACK-UP/);
		expect(verify().code).toBe(1);

		t.sqlite.exec('CREATE TABLE only_live (x)');
		snapshotInto(t.sqlite, backup);
		t.sqlite.exec('DROP TABLE only_live');
		const result = verify();
		expect(result.out).toMatch(/only_live\s+0\s+-\s+ONTBREEKT IN LIVE/);
		expect(result.code).toBe(1);
	});

	it('fails a backup that does not pass integrity_check, without comparing counts', () => {
		changeBackup((sqlite) => {
			sqlite.exec(
				'CREATE TABLE probe (a, b); CREATE INDEX probe_i ON probe (a); INSERT INTO probe VALUES (1, 2)'
			);
			// the index keeps its entry for column a while it now claims to cover column b
			sqlite.unsafeMode(true);
			sqlite.pragma('writable_schema = ON');
			sqlite.exec(
				"UPDATE sqlite_master SET sql = 'CREATE INDEX probe_i ON probe (b)' WHERE name = 'probe_i'"
			);
		});
		const result = verify();
		expect(result.code).toBe(1);
		expect(result.out).toMatch(/\(integrity_check\): (?!ok)/);
		expect(result.out).not.toContain('status');
		expect(result.out).toMatch(/resultaat: MISLUKT$/);
	});

	it('fails a file that is not a database, and a damaged one', () => {
		const garbage = join(dirname(t.file), 'garbage.db');
		writeFileSync(garbage, 'this is not a database'.repeat(100));
		const unreadable = verify([garbage]);
		expect(unreadable.code).toBe(1);
		expect(unreadable.err).toContain('fout:');

		const damaged = join(dirname(t.file), 'damaged.db');
		const bytes = readFileSync(backup);
		bytes.fill(0xff, 4096, 8192);
		writeFileSync(damaged, bytes);
		expect(verify([damaged]).code).toBe(1);
	});

	it('refuses a missing file, the live database itself and a copy with a -wal file', () => {
		expect(verify([join(dirname(t.file), 'none.db')])).toMatchObject({ code: 1 });
		expect(verify([backup], join(dirname(t.file), 'none.db')).err).toContain('Geen database op');
		expect(verify([t.file]).err).toContain('de database zelf');

		const copy = join(dirname(t.file), 'copy.db');
		copyFileSync(backup, copy);
		writeFileSync(`${copy}-wal`, 'pending changes');
		const result = verify([copy]);
		expect(result.code).toBe(1);
		expect(result.err).toContain('-wal');
	});

	it.each([[[]], [['a.db', 'b.db']], [['']]])('exits 2 on wrong usage: %j', (argv) => {
		const result = verify(argv);
		expect(result.code).toBe(2);
		expect(result.err).toContain('Gebruik');
	});
});
