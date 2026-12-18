import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type AppDatabase } from '../../src/lib/server/db/client';
import { getMatch, listGrades } from '../../src/lib/server/db/match-queries';
import { createMatch, setGrade, updateMatch } from '../../src/lib/server/db/matches';
import { createFileTestDb, rawInsert, sqliteErrorCode, type TestDb } from '../helpers/test-db';

// Two connections to one WAL database file, the way the app and a CLI command (or a second
// request after a restart) would see it. better-sqlite3 is synchronous, so the connections cannot
// interleave inside a call; they can only take turns, or one can hold the write lock while the
// other tries to write.

const T1 = '2026-09-12T20:00:00.000Z';
const T2 = '2026-09-13T08:00:00.000Z';
const T3 = '2026-09-14T08:00:00.000Z';
const at = (iso: string) => ({ now: () => iso });

let first: TestDb & { file: string };
let second: AppDatabase;
let seasonId: string;

beforeEach(() => {
	first = createFileTestDb();
	second = openDatabase(first.file);
	seasonId = rawInsert(first.sqlite, 'season', { label: '2026-2027' });
});

afterEach(() => {
	// close both connections before the temp directory goes: on Windows an open database keeps its
	// -wal and -shm files locked
	if (second.$client.open) second.$client.close();
	first.close();
});

const revisionNumbers = (matchId: string) =>
	(
		first.sqlite
			.prepare('SELECT revision_no FROM match_revision WHERE match_id = ? ORDER BY revision_no')
			.all(matchId) as Array<{ revision_no: number }>
	).map((row) => row.revision_no);

describe('two connections to the same database file', () => {
	it('both run in WAL mode with foreign keys on', () => {
		for (const sqlite of [first.sqlite, second.$client]) {
			expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
			expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
		}
	});

	it('see each other writes, and revision numbers stay gapless across connections', () => {
		const created = createMatch(first.db, { seasonId, scope: 'national' }, at(T1));
		// the second connection reads what the first committed
		expect(getMatch(second, created.id)).toEqual(created);

		updateMatch(second, created.id, { notes: 'from the second connection' }, at(T2));
		setGrade(first.db, created.id, { source: 'self', score10: 8 }, at(T3));
		updateMatch(second, created.id, { notes: 'and again' }, at(T3));

		// no connection keeps a revision counter of its own: the next number is read from the file
		expect(revisionNumbers(created.id)).toEqual([1, 2, 3, 4]);
		expect(listGrades(second, created.id).map((grade) => grade.source)).toEqual(['self']);
		expect(getMatch(first.db, created.id)?.notes).toBe('and again');
	});

	it('a write that cannot get the lock fails cleanly, and a retry after the lock is gone works', () => {
		const created = createMatch(first.db, { seasonId, scope: 'national' }, at(T1));
		// do not wait the full five seconds of the real busy timeout
		second.$client.pragma('busy_timeout = 1');

		// the first connection holds the write lock, as an open importer transaction would
		first.sqlite.exec('BEGIN IMMEDIATE');
		let error: unknown;
		try {
			updateMatch(second, created.id, { notes: 'blocked' }, at(T2));
		} catch (thrown) {
			error = thrown;
		} finally {
			first.sqlite.exec('ROLLBACK');
		}
		expect(sqliteErrorCode(error)).toBe('SQLITE_BUSY');
		expect(getMatch(first.db, created.id)).toEqual(created);
		expect(revisionNumbers(created.id)).toEqual([1]);

		const retried = updateMatch(second, created.id, { notes: 'retry' }, at(T3));
		expect(retried.notes).toBe('retry');
		expect(revisionNumbers(created.id)).toEqual([1, 2]);
	});

	it('does not show an uncommitted change or its revision to the other connection', () => {
		const created = createMatch(first.db, { seasonId, scope: 'national' }, at(T1));
		first.sqlite.exec('BEGIN');
		try {
			first.sqlite.prepare('UPDATE "match" SET notes = ? WHERE id = ?').run('draft', created.id);
			// WAL gives the second connection a consistent snapshot of the committed state
			expect(getMatch(second, created.id)?.notes).toBeNull();
		} finally {
			first.sqlite.exec('ROLLBACK');
		}
		expect(getMatch(second, created.id)?.notes).toBeNull();
	});
});
