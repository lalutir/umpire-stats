import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	CHECK,
	createTestDb,
	expectConstraint,
	rawInsert,
	TRIGGER,
	UNIQUE,
	type TestDb
} from '../helpers/test-db';

// Migrations 0003 and 0004: import_run and import_row keep the raw rows forever (triggers), and
// person_alias records which spelling of a name belongs to which person.

let t: TestDb;
let runId: string;
let rowId: string;
const SHA = 'a'.repeat(64);

beforeAll(() => {
	t = createTestDb();
	runId = rawInsert(t.sqlite, 'import_run', {
		source: 'refassist_pdf',
		started_at: '2026-12-20T10:00:00.000Z'
	});
	rowId = rawInsert(t.sqlite, 'import_row', {
		run_id: runId,
		row_no: 1,
		source_key: SHA,
		raw_json: JSON.stringify({ file: { name: 'a.pdf' } })
	});
});
afterAll(() => t.close());

describe('import_run', () => {
	it('starts previewed with zero counts', () => {
		const row = t.sqlite.prepare('SELECT * FROM import_run WHERE id = ?').get(runId) as Record<
			string,
			unknown
		>;
		expect(row).toMatchObject({
			status: 'previewed',
			rows_total: 0,
			rows_created: 0,
			rows_updated: 0,
			rows_skipped: 0,
			rows_failed: 0
		});
	});

	it.each([
		['an unknown source', { source: 'sheets' }],
		['an unknown status', { status: 'running' }],
		['a negative count', { rows_failed: -1 }],
		['a fractional count', { rows_total: 1.5 }],
		['a malformed file hash', { file_sha256: 'ABC' }],
		['decisions that are not an object', { decisions_json: '[]' }]
	])('rejects %s', (_label, patch) => {
		expectConstraint(
			() =>
				rawInsert(t.sqlite, 'import_run', {
					source: 'refassist_pdf',
					started_at: '2026-12-20T10:00:00.000Z',
					...patch
				}),
			CHECK
		);
	});

	it('can change status and counts (the run is a log, not frozen)', () => {
		t.sqlite
			.prepare("UPDATE import_run SET status = 'applied', rows_created = 2 WHERE id = ?")
			.run(runId);
		const row = t.sqlite.prepare('SELECT status FROM import_run WHERE id = ?').get(runId) as {
			status: string;
		};
		expect(row.status).toBe('applied');
	});

	it('cannot be deleted or replaced', () => {
		expectConstraint(
			() => t.sqlite.prepare('DELETE FROM import_run WHERE id = ?').run(runId),
			TRIGGER,
			'import_run is kept forever'
		);
		expectConstraint(
			() =>
				rawInsert(
					t.sqlite,
					'import_run',
					{ id: runId, source: 'excel', started_at: '2026-12-20T10:00:00.000Z' },
					'INSERT OR REPLACE'
				),
			TRIGGER
		);
	});
});

describe('import_row', () => {
	it.each([
		['an unknown status', { status: 'done' }],
		['row number 0', { row_no: 0 }],
		['raw JSON that is not an object', { raw_json: '[1]' }],
		['raw JSON that is not JSON', { raw_json: 'not json' }],
		['result JSON that is not JSON', { result_json: '{' }]
	])('rejects %s', (_label, patch) => {
		expectConstraint(
			() =>
				rawInsert(t.sqlite, 'import_row', { run_id: runId, row_no: 2, raw_json: '{}', ...patch }),
			CHECK
		);
	});

	it('needs an existing run', () => {
		expect(() =>
			rawInsert(t.sqlite, 'import_row', { run_id: 'no-such-run', row_no: 1, raw_json: '{}' })
		).toThrow(/FOREIGN KEY/);
	});

	it('can change status, match, error and the journal', () => {
		t.sqlite
			.prepare(
				"UPDATE import_row SET status = 'failed', error = 'unreadable', result_json = '[]' WHERE id = ?"
			)
			.run(rowId);
		const row = t.sqlite
			.prepare('SELECT status, error FROM import_row WHERE id = ?')
			.get(rowId) as {
			status: string;
			error: string;
		};
		expect(row).toEqual({ status: 'failed', error: 'unreadable' });
	});

	it.each([
		['raw_json', '\'{"x":1}\''],
		['row_no', '9'],
		['source_key', "'b'"],
		['sheet', "'Nationaal'"],
		['run_id', `'${'x'}'`]
	])('never changes %s: the raw row is kept as read', (column, value) => {
		expectConstraint(
			() => t.sqlite.prepare(`UPDATE import_row SET ${column} = ${value} WHERE id = ?`).run(rowId),
			TRIGGER,
			'the raw row cannot be changed'
		);
	});

	it('allows an update that leaves the raw columns as they are', () => {
		t.sqlite
			.prepare('UPDATE import_row SET raw_json = raw_json, row_no = 1 WHERE id = ?')
			.run(rowId);
	});

	it('cannot be deleted or replaced', () => {
		expectConstraint(
			() => t.sqlite.prepare('DELETE FROM import_row WHERE id = ?').run(rowId),
			TRIGGER,
			'import_row is kept forever'
		);
		expectConstraint(
			() =>
				rawInsert(
					t.sqlite,
					'import_row',
					{ id: rowId, run_id: runId, row_no: 5, raw_json: '{}' },
					'INSERT OR REPLACE'
				),
			TRIGGER
		);
	});
});

describe('person_alias', () => {
	it('allows one live alias per normalised spelling, and a new one after a soft delete', () => {
		const a = rawInsert(t.sqlite, 'person', {
			display_name: 'Test Anna',
			normalized_name: 'test anna'
		});
		const b = rawInsert(t.sqlite, 'person', {
			display_name: 'Test Bea',
			normalized_name: 'test bea'
		});
		const first = rawInsert(t.sqlite, 'person_alias', {
			person_id: a,
			alias: 'T. Anna',
			normalized_alias: 't. anna'
		});
		expectConstraint(
			() =>
				rawInsert(t.sqlite, 'person_alias', {
					person_id: b,
					alias: 'T. ANNA',
					normalized_alias: 't. anna'
				}),
			UNIQUE
		);
		t.sqlite
			.prepare("UPDATE person_alias SET deleted_at = '2026-12-20T10:00:00.000Z' WHERE id = ?")
			.run(first);
		rawInsert(t.sqlite, 'person_alias', {
			person_id: b,
			alias: 'T. Anna',
			normalized_alias: 't. anna'
		});
	});
});
