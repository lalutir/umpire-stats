// What keeps an Excel import safe when something goes wrong or is done twice: a row whose write
// fails is reported and the others still import; two previews of one file confirmed one after the
// other make no duplicates; a preview leaves the whole database as it was (the audit log and the run
// rows included); and the Excel run functions never touch a PDF run, nor the PDF ones an Excel run.
// Workbooks are built in code (tests/helpers/xlsx.ts), every name is fictional.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	applyExcelRun,
	createExcelRun,
	discardExcelRun,
	getExcelRun,
	listExcelRuns,
	previewExcelRun,
	undoExcelRun
} from '../../src/lib/server/import/excel/lifecycle';
import { nameRefId } from '../../src/lib/server/import/execute';
import {
	applyRun,
	createUploadRun,
	discardRun,
	getRun,
	listRuns,
	previewRun,
	RunNotFoundError,
	undoRun
} from '../../src/lib/server/import/runs';
import { NO_DECISIONS } from '../../src/lib/server/import/types';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import { smallWorkbook, standardWorkbook, type RowSpec } from '../helpers/excel-fixture';
import { buildFormPdf } from '../helpers/refassist-pdf';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => {
	vi.restoreAllMocks();
	env.close();
});

type Row = Record<string, unknown>;

const row = (partner: string, extra: RowSpec = {}): RowSpec => ({
	partner,
	self: 7,
	partnerGrade: 8,
	cijfer: 7.5,
	green: 0,
	yellow: 0,
	red: 0,
	...extra
});

function book(...rows: RowSpec[]): Uint8Array {
	return smallWorkbook((sheet) => {
		sheet.season('2024/2025');
		for (const spec of rows) sheet.match(spec);
	});
}

const KEY = (n: number) => `excel:national:2024-2025:${n}:1`;

/** Every row of every table an import can touch, in insertion order: one string to compare. */
const TABLES = [
	'season',
	'competition',
	'person',
	'person_alias',
	'attachment',
	'match',
	'match_grade',
	'tournament_grade',
	'match_revision',
	'audit_log',
	'import_run',
	'import_row'
] as const;

function fingerprint(): Record<string, string> {
	return Object.fromEntries(
		TABLES.map((table) => [
			table,
			JSON.stringify(env.rows(`SELECT * FROM ${table} ORDER BY rowid`))
		])
	);
}

/** Makes the insert of one match (by external id) fail the way a broken constraint would. */
function refuseMatchInsert(externalId: string): void {
	env.t.sqlite.exec(
		`CREATE TRIGGER refuse_test_match BEFORE INSERT ON match
		   WHEN NEW.external_id = '${externalId}'
		 BEGIN SELECT RAISE(ABORT, 'test: write refused'); END`
	);
}

/** What was logged, as text: an error's name and message, other values as JSON. */
function loggedText(spy: { mock: { calls: unknown[][] } }): string {
	return spy.mock.calls
		.flat()
		.map((value) =>
			value instanceof Error ? `${value.name}: ${value.message}` : JSON.stringify(value)
		)
		.join('\n');
}

describe('a row whose write fails', () => {
	const sheet = () =>
		book(
			row('Anna Test', { self: 8 }),
			row('Bram Voorbeeld', { self: 7 }), // #2, the one that cannot be written
			row('Chris Fictief', { self: 6 }),
			row('Bram Voorbeeld', { self: 9 })
		);

	it('fails alone and writes nothing of itself, and the other rows import', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		refuseMatchInsert(KEY(2));
		const runId = env.importWorkbook(sheet());

		expect(env.count('match')).toBe(3);
		expect(env.count('match', `WHERE external_id = '${KEY(2)}'`)).toBe(0);
		expect(env.count('match', "WHERE source = 'excel'")).toBe(3);
		// Only the matches that exist have grades and revisions.
		expect(env.count('match_grade')).toBe(6);
		expect(env.count('match_revision')).toBe(env.count('match') + env.count('match_grade'));
		// A person made for the failed row is not left behind, and the later row that names the same
		// partner makes the person once.
		expect(
			env
				.rows<Row>('SELECT display_name FROM person ORDER BY display_name')
				.map((p) => p.display_name)
		).toEqual(['Anna Test', 'Bram Voorbeeld', 'Chris Fictief']);
		expect(
			env.count(
				'match',
				"WHERE partner_id = (SELECT id FROM person WHERE display_name = 'Bram Voorbeeld')"
			)
		).toBe(1);

		const { run, rows } = getExcelRun(env.t.db, runId);
		expect(run).toMatchObject({ status: 'applied', rowsCreated: 3, rowsFailed: 1 });
		const failed = rows.filter((entry) => entry.status === 'failed');
		expect(failed).toHaveLength(1);
		expect(failed[0].error).toBe('write_failed');
		// The failed row is still kept raw, with its cells.
		expect(JSON.parse(failed[0].rawJson)).toMatchObject({ kind: 'match', externalId: KEY(2) });
		expect(log).toHaveBeenCalled();
	});

	it('is reported the same in the preview, which writes nothing', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		refuseMatchInsert(KEY(2));
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: sheet() });
		const before = fingerprint();

		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.totals).toMatchObject({ rows: 4, created: 3, failed: 1 });
		const failed = outcome.rows.filter((entry) => entry.status === 'failed');
		expect(failed.map((entry) => [entry.externalId, entry.reason, entry.matchId])).toEqual([
			[KEY(2), 'write_failed', null]
		]);
		expect(fingerprint()).toEqual(before);

		// Confirming does what the preview said.
		const applied = applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(applied.totals).toEqual(outcome.totals);
	});

	it('logs no partner name and no SQL', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		refuseMatchInsert(KEY(2));
		env.importWorkbook(sheet());
		const text = loggedText(log);
		expect(text).toMatch(/sheet row \d+ failed/);
		// what went wrong, as the driver's code; no message at all
		expect(text).toContain('SQLITE_CONSTRAINT_TRIGGER');
		expect(text).not.toContain('test: write refused');
		expect(text).not.toContain('Bram');
		expect(text).not.toMatch(/insert into|values \(/i);
	});

	it('is imported by the next run once the cause is gone, and nothing else changes', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		refuseMatchInsert(KEY(2));
		env.importWorkbook(sheet());
		env.t.sqlite.exec('DROP TRIGGER refuse_test_match');
		const before = env.snapshot();

		const { runId, closed } = createExcelRun(env.ctx, { name: 'again.xlsx', bytes: sheet() });
		expect(closed).toBe(false); // there is a row left to write
		const applied = applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(applied.totals).toMatchObject({ created: 1, updated: 0, unchanged: 3, failed: 0 });
		expect(env.count('match')).toBe(4);
		expect(env.count('person')).toBe(before.person); // the partner already existed
		expect(env.count('match', `WHERE external_id = '${KEY(2)}'`)).toBe(1);
	});
});

describe('a tournament grade whose write fails', () => {
	it('is reported as a warning and does not take the matches down with it', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		env.t.sqlite.exec(
			`CREATE TRIGGER refuse_test_tournament BEFORE INSERT ON tournament_grade
			 BEGIN SELECT RAISE(ABORT, 'test: write refused'); END`
		);
		const bytes = smallWorkbook(
			(sheet) => {
				sheet.season('2025/2026').match(row('Anna Test'));
			},
			{
				international: (sheet) => {
					sheet.season('2025/2026');
					for (const country2 of ['Spain', 'Wales']) {
						sheet.match({
							...row('Anna Test', { cijfer: 7.4 }),
							country1: 'Canada',
							country2,
							competition: 'Master World Cup',
							category: 'Mens O50'
						});
					}
				}
			}
		);
		const runId = env.importWorkbook(bytes);

		expect(env.count('match')).toBe(3);
		expect(env.count('tournament_grade')).toBe(0);
		const { run } = getExcelRun(env.t.db, runId);
		expect(run).toMatchObject({ status: 'applied', rowsCreated: 3, rowsFailed: 0 });
		const summary = JSON.parse(run.decisionsJson ?? '{}').summary;
		expect(summary.warnings).toEqual([
			expect.stringMatching(/^tournament_failed:Master World Cup:/)
		]);
		expect(summary.totals.tournamentGrades).toBe(0);
	});
});

describe('two previews of one file', () => {
	it('confirmed one after the other make the matches once, and the second changes nothing', () => {
		const bytes = standardWorkbook();
		const first = createExcelRun(env.ctx, { name: 'a.xlsx', bytes });
		const second = createExcelRun(env.ctx, { name: 'b.xlsx', bytes });
		// Both were previewed before either was confirmed, so both look new.
		expect(first.closed).toBe(false);
		expect(second.closed).toBe(false);
		expect(previewExcelRun(env.ctx, second.runId, NO_DECISIONS).outcome.totals.created).toBe(30);

		applyExcelRun(env.ctx, first.runId, NO_DECISIONS);
		const afterFirst = env.snapshot();
		expect(afterFirst.match).toBe(30);

		// The second preview is now computed against what the first wrote.
		const preview = previewExcelRun(env.ctx, second.runId, NO_DECISIONS).outcome;
		expect(preview.totals).toMatchObject({ created: 0, updated: 0, unchanged: 30, failed: 0 });
		const applied = applyExcelRun(env.ctx, second.runId, NO_DECISIONS);
		expect(applied.totals).toMatchObject({ created: 0, updated: 0, unchanged: 30, failed: 0 });
		expect(env.snapshot()).toEqual(afterFirst);
		expect(getExcelRun(env.t.db, second.runId).run).toMatchObject({
			status: 'applied',
			rowsCreated: 0,
			rowsFailed: 0
		});
		// One stored original and one attachment: the same bytes under one hash.
		expect(env.count('attachment')).toBe(1);
	});
});

describe('a preview writes nothing at all', () => {
	it('leaves every table as it was: the audit log and the run rows too, with and without decisions', () => {
		env.importWorkbook(book(row('Anna Test'), row('Bram Voorbeeld')));
		const anna = env.rows<Row>("SELECT id FROM person WHERE display_name = 'Anna Test'")[0]
			.id as string;
		// A changed grade, an appended row and a typo of a known name.
		const { runId } = createExcelRun(env.ctx, {
			name: 'changed.xlsx',
			bytes: book(
				row('Anna Test', { self: 9, cijfer: 8.5, green: 2 }),
				row('Bram Voorbeeld'),
				row('Anna Tets')
			)
		});
		const before = fingerprint();

		const plain = previewExcelRun(env.ctx, runId, NO_DECISIONS).outcome;
		expect(plain.totals).toMatchObject({ created: 1, updated: 1, unchanged: 1 });
		expect(fingerprint()).toEqual(before);

		const named = previewExcelRun(env.ctx, runId, {
			names: { [nameRefId('person', 'Anna Tets')]: anna },
			links: {},
			grades: {}
		});
		expect(named.run.status).toBe('previewed');
		expect(fingerprint()).toEqual(before);
		expect(getExcelRun(env.t.db, runId).run).toMatchObject({
			status: 'previewed',
			rowsCreated: 0,
			rowsUpdated: 0,
			finishedAt: null
		});
		expect(env.count('audit_log', "WHERE action = 'import.applied'")).toBe(1); // the first import only
	});

	it('leaves the match of a PDF alone when the owner previews linking a row to it', async () => {
		const pdf = buildFormPdf({
			kind: 'self',
			template: 'T2',
			author: 'Test Umpire',
			people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' }
		});
		const upload = await createUploadRun(env.ctx, [{ name: 'self.pdf', bytes: pdf }]);
		if (!upload.closed) applyRun(env.ctx, upload.runId, NO_DECISIONS);
		const match = env.rows<Row>('SELECT id FROM match')[0].id as string;
		const self = env.rows<Row>(
			"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'self'",
			match
		)[0].score_10 as number;

		const bytes = smallWorkbook((sheet) => {
			sheet.season('2026/2027').match({
				partner: 'Test Partner',
				self: Math.round(self * 100) / 100,
				partnerGrade: 8,
				green: 1,
				yellow: 0,
				red: 0
			});
		});
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes });
		const before = fingerprint();

		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.rows[0]).toMatchObject({ target: 'linked', status: 'updated', matchId: match });
		expect(fingerprint()).toEqual(before);
		expect(
			env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', match)[0].cards_green
		).not.toBe(1);
	});
});

describe('the two sources stay apart', () => {
	async function pdfRun(): Promise<string> {
		const bytes = buildFormPdf({
			kind: 'self',
			template: 'T2',
			author: 'Test Umpire',
			people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' }
		});
		return (await createUploadRun(env.ctx, [{ name: 'self.pdf', bytes }])).runId;
	}

	it('does not let an Excel function open, change or undo a PDF run', async () => {
		const pdfId = await pdfRun();
		const before = fingerprint();

		expect(() => getExcelRun(env.t.db, pdfId)).toThrow(RunNotFoundError);
		expect(() => previewExcelRun(env.ctx, pdfId, NO_DECISIONS)).toThrow(RunNotFoundError);
		expect(() => applyExcelRun(env.ctx, pdfId, NO_DECISIONS)).toThrow(RunNotFoundError);
		expect(() => discardExcelRun(env.ctx, pdfId)).toThrow(RunNotFoundError);
		expect(() => undoExcelRun(env.ctx, pdfId)).toThrow(RunNotFoundError);
		expect(fingerprint()).toEqual(before);
		expect(getRun(env.t.db, pdfId).run.status).toBe('previewed');
	});

	it('does not let a PDF function open, change or undo an Excel run', () => {
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: book(row('Anna Test')) });
		const before = fingerprint();

		expect(() => getRun(env.t.db, runId)).toThrow(RunNotFoundError);
		expect(() => previewRun(env.t.db, runId, NO_DECISIONS)).toThrow(RunNotFoundError);
		expect(() => applyRun(env.ctx, runId, NO_DECISIONS)).toThrow(RunNotFoundError);
		expect(() => discardRun(env.ctx, runId)).toThrow(RunNotFoundError);
		expect(() => undoRun(env.ctx, runId)).toThrow(RunNotFoundError);
		expect(fingerprint()).toEqual(before);
		expect(getExcelRun(env.t.db, runId).run.status).toBe('previewed');
	});

	it('lists the runs of each source on its own', async () => {
		const pdfId = await pdfRun();
		const excel = createExcelRun(env.ctx, { name: 's.xlsx', bytes: book(row('Anna Test')) });
		expect(listRuns(env.t.db).map((run) => run.id)).toEqual([pdfId]);
		expect(listExcelRuns(env.t.db).map((run) => run.id)).toEqual([excel.runId]);
	});
});
