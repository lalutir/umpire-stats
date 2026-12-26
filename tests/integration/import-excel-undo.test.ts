// Undoing and discarding an Excel run: what the run created is soft deleted (nothing is removed),
// what it filled or replaced is put back, its aliases are withdrawn, and an undo that would hide
// later work is refused. The raw rows stay, triggers included.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { updateMatch } from '../../src/lib/server/db/matches';
import {
	applyExcelRun,
	createExcelRun,
	discardExcelRun,
	getExcelRun,
	undoExcelRun
} from '../../src/lib/server/import/excel/lifecycle';
import { nameRefId } from '../../src/lib/server/import/execute';
import { RunStateError, UndoBlockedError } from '../../src/lib/server/import/runs';
import { NO_DECISIONS } from '../../src/lib/server/import/types';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import { smallWorkbook, standardWorkbook } from '../helpers/excel-fixture';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

type Row = Record<string, unknown>;

const book = (...rows: Array<{ partner: string; self: number }>) =>
	smallWorkbook((sheet) => {
		sheet.season('2024/2025');
		for (const row of rows) sheet.match({ ...row, green: 0, yellow: 0, red: 0 });
	});

describe('undo of an applied run', () => {
	it('soft deletes the matches, grades, tournament grade and attachment, and removes nothing', () => {
		const runId = env.importWorkbook(standardWorkbook());
		const before = env.snapshot();
		const rawRows = env.count('import_row');

		expect(undoExcelRun(env.ctx, runId)).toEqual({ matchesHidden: 30 });

		// Nothing was removed: every table still has every row.
		expect({ ...env.snapshot(), match_revision: 0 }).toEqual({ ...before, match_revision: 0 });
		expect(env.count('import_row')).toBe(rawRows);
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.count('match_grade', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.count('tournament_grade', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.count('attachment', 'WHERE deleted_at IS NULL')).toBe(0);
		// A delete revision per match, after the 'import' ones. The five colleagues the sheet added are
		// hidden too, as no match names them any more; their rows stay (the snapshot above).
		expect(env.count('match_revision', "WHERE reason = 'delete'")).toBe(30);
		expect(env.count('person', 'WHERE deleted_at IS NULL')).toBe(0);

		const { run, rows } = getExcelRun(env.t.db, runId);
		expect(run.status).toBe('undone');
		expect(rows.filter((row) => row.status === 'undone')).toHaveLength(30);
		expect(rows.filter((row) => row.status === 'skipped').length).toBeGreaterThan(30); // header, season, Totaal
		const audit = env.rows<Row>("SELECT detail_json FROM audit_log WHERE action = 'import.undone'");
		expect(audit.map((a) => JSON.parse(a.detail_json as string))).toEqual([
			{ scope: 'excel', count: 30 }
		]);
	});

	it('cannot be undone twice', () => {
		const runId = env.importWorkbook(book({ partner: 'Anna Test', self: 7 }));
		undoExcelRun(env.ctx, runId);
		expect(() => undoExcelRun(env.ctx, runId)).toThrow(RunStateError);
	});

	it('is refused, with nothing undone, when a match of the run was changed afterwards', () => {
		const runId = env.importWorkbook(
			book({ partner: 'Anna Test', self: 7 }, { partner: 'Bram Voorbeeld', self: 8 })
		);
		const matchId = env.rows<Row>("SELECT id FROM match WHERE external_id LIKE '%:2:1'")[0]
			.id as string;
		updateMatch(env.t.db, matchId, { discipline: 'indoor' }, { reason: 'edit' });
		const before = env.snapshot();

		let error: unknown;
		try {
			undoExcelRun(env.ctx, runId);
		} catch (e) {
			error = e;
		}
		expect(error).toBeInstanceOf(UndoBlockedError);
		expect((error as UndoBlockedError).matchIds).toEqual([matchId]);
		expect(env.snapshot()).toEqual(before);
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(2);
		expect(getExcelRun(env.t.db, runId).run.status).toBe('applied');
	});

	it('puts back what the run replaced on a match that the sheet created earlier', () => {
		env.importWorkbook(book({ partner: 'Anna Test', self: 7 }));
		const second = env.importWorkbook(book({ partner: 'Anna Test', self: 9 }));
		expect(
			env.rows<Row>("SELECT score_10 FROM match_grade WHERE source = 'self' AND deleted_at IS NULL")
		).toEqual([{ score_10: 9 }]);
		undoExcelRun(env.ctx, second);
		expect(
			env.rows<Row>("SELECT score_10 FROM match_grade WHERE source = 'self' AND deleted_at IS NULL")
		).toEqual([{ score_10: 7 }]);
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(1);
	});

	it('withdraws the alias the run learned', () => {
		env.importWorkbook(book({ partner: 'Anna Test', self: 7 }));
		const anna = env.rows<Row>('SELECT id FROM person')[0].id as string;
		const { runId } = createExcelRun(env.ctx, {
			name: 'two.xlsx',
			bytes: book({ partner: 'Anna Test', self: 7 }, { partner: 'Anna Tets', self: 6 })
		});
		applyExcelRun(env.ctx, runId, {
			names: { [nameRefId('person', 'Anna Tets')]: anna },
			links: {},
			grades: {}
		});
		expect(env.count('person_alias', 'WHERE deleted_at IS NULL')).toBe(1);
		undoExcelRun(env.ctx, runId);
		expect(env.count('person_alias', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.count('person_alias')).toBe(1);
	});
});

describe('importing again after an undo', () => {
	it('restores the hidden matches (same ids), adds their grades again and stores the attachment again', () => {
		const bytes = standardWorkbook();
		const runId = env.importWorkbook(bytes);
		const ids = env.rows<Row>('SELECT id FROM match ORDER BY external_id').map((r) => r.id);
		undoExcelRun(env.ctx, runId);

		const again = createExcelRun(env.ctx, { name: 'sheet.xlsx', bytes });
		expect(again.closed).toBe(false);
		applyExcelRun(env.ctx, again.runId, NO_DECISIONS);

		expect(env.rows<Row>('SELECT id FROM match ORDER BY external_id').map((r) => r.id)).toEqual(
			ids
		);
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(30);
		expect(env.count('match_grade', 'WHERE deleted_at IS NULL')).toBe(58);
		expect(env.count('tournament_grade', 'WHERE deleted_at IS NULL')).toBe(1);
		expect(env.count('attachment', 'WHERE deleted_at IS NULL')).toBe(1);
		expect(env.count('match_revision', "WHERE reason = 'restore'")).toBe(0); // restores are import revisions
		expect(getExcelRun(env.t.db, again.runId).run).toMatchObject({
			rowsCreated: 30,
			rowsUpdated: 0
		});
		// A restored run can be undone again.
		expect(undoExcelRun(env.ctx, again.runId)).toEqual({ matchesHidden: 30 });
	});

	// A run that wrote nothing (the same file again) is applied at once and keeps its rows pointing at
	// the match. It must not become the base of the next import: the undo of the run before it emptied
	// what that base says is there.
	const withGrades = (self: number) =>
		smallWorkbook((sheet) => {
			sheet.season('2024/2025');
			sheet.match({ partner: 'Anna Test', self, partnerGrade: 8, green: 1, yellow: 0, red: 0 });
		});
	const liveGrades = () =>
		env.rows<Row>(
			'SELECT source, score_10 FROM match_grade WHERE deleted_at IS NULL ORDER BY source'
		);

	it('brings the grades back when a run that wrote nothing came between the run and its undo', () => {
		const bytes = withGrades(7);
		const first = env.importWorkbook(bytes);
		const noop = createExcelRun(env.ctx, { name: 'again.xlsx', bytes });
		expect(noop.closed).toBe(true);
		const matchId = env.rows<Row>('SELECT id FROM match')[0].id as string;

		undoExcelRun(env.ctx, first);
		expect(liveGrades()).toEqual([]);

		const again = createExcelRun(env.ctx, { name: 'third.xlsx', bytes });
		expect(again.closed).toBe(false);
		applyExcelRun(env.ctx, again.runId, NO_DECISIONS);
		expect(
			env.rows<Row>('SELECT deleted_at, cards_green FROM match WHERE id = ?', matchId)
		).toEqual([{ deleted_at: null, cards_green: 1 }]);
		expect(liveGrades()).toEqual([
			{ source: 'partner', score_10: 8 },
			{ source: 'self', score_10: 7 }
		]);
		expect(env.count('match')).toBe(1);
	});

	it('takes the base from the run before when the run that changed a grade is undone', () => {
		env.importWorkbook(withGrades(7));
		const changed = withGrades(9);
		const second = env.importWorkbook(changed);
		expect(createExcelRun(env.ctx, { name: 'again.xlsx', bytes: changed }).closed).toBe(true);

		undoExcelRun(env.ctx, second);
		expect(liveGrades()).toEqual([
			{ source: 'partner', score_10: 8 },
			{ source: 'self', score_10: 7 }
		]);

		// The sheet still says 9: it is a change against the 7 the database holds again.
		const again = createExcelRun(env.ctx, { name: 'third.xlsx', bytes: changed });
		expect(again.closed).toBe(false);
		applyExcelRun(env.ctx, again.runId, NO_DECISIONS);
		expect(liveGrades()).toEqual([
			{ source: 'partner', score_10: 8 },
			{ source: 'self', score_10: 9 }
		]);
	});
});

describe('raw rows are kept forever', () => {
	it('survive an undo and cannot be deleted or rewritten', () => {
		const runId = env.importWorkbook(standardWorkbook());
		undoExcelRun(env.ctx, runId);
		const { rows } = getExcelRun(env.t.db, runId);
		expect(rows.length).toBeGreaterThan(60);
		expect(rows.some((row) => JSON.parse(row.rawJson).kind === 'totals')).toBe(true);
		expect(() => env.t.sqlite.prepare('DELETE FROM import_row').run()).toThrow();
		expect(() => env.t.sqlite.prepare("UPDATE import_row SET raw_json = '{}'").run()).toThrow();
		expect(() => env.t.sqlite.prepare('DELETE FROM import_run').run()).toThrow();
		expect(env.count('import_row')).toBe(rows.length);
	});
});

describe('discarding a preview', () => {
	it('writes nothing, keeps the raw rows and the stored file, and marks the pending rows skipped', () => {
		const { runId } = createExcelRun(env.ctx, { name: 'sheet.xlsx', bytes: standardWorkbook() });
		const rows = env.count('import_row');
		discardExcelRun(env.ctx, runId);
		expect(env.snapshot()).toMatchObject({ match: 0, match_grade: 0, person: 0, attachment: 0 });
		expect(env.count('import_row')).toBe(rows);
		expect(env.count('import_row', "WHERE status = 'pending'")).toBe(0);
		const { run } = getExcelRun(env.t.db, runId);
		expect(run.status).toBe('discarded');
		expect(env.count('audit_log', "WHERE action = 'import.discarded'")).toBe(1);
		expect(() => applyExcelRun(env.ctx, runId, NO_DECISIONS)).toThrow(RunStateError);
	});
});
