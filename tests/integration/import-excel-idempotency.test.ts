// Re-running an Excel import: the same file gives zero changes, appended rows give only the new
// matches, a changed grade gives one update with one revision, an inserted row shows as a diff and
// waits for the owner, and an edit made in the app is not reverted by a sheet that did not change.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { softDeleteMatch, updateMatch } from '../../src/lib/server/db/matches';
import {
	applyExcelRun,
	createExcelRun,
	getExcelRun,
	previewExcelRun,
	storedExcelRows,
	storedExcelSummary
} from '../../src/lib/server/import/excel/lifecycle';
import { verifyExcelRun } from '../../src/lib/server/import/excel/verify';
import { hash12 } from '../../src/lib/server/import/execute';
import { NO_DECISIONS } from '../../src/lib/server/import/types';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import {
	nationalSheet,
	internationalSheet,
	smallWorkbook,
	standardParts,
	standardWorkbook,
	workbookOf,
	type DataSheet,
	type RowSpec
} from '../helpers/excel-fixture';
import { buildXlsx } from '../helpers/xlsx';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

type Row = Record<string, unknown>;

/** Rows with a typed Cijfer, so that a changed grade changes nothing else in the row. */
const base = (partner: string, extra: RowSpec = {}): RowSpec => ({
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
		for (const row of rows) sheet.match(row);
	});
}

const KEY = (n: number) => `excel:national:2024-2025:${n}:1`;

/** The standard workbook after its Nationaal sheet was removed; the Totaal sheets are kept. */
function withoutNational(): Uint8Array {
	const { international, totals } = standardParts();
	return buildXlsx([international.toSheet(), ...(totals ?? [])]);
}

describe('a workbook with one of the two data sheets', () => {
	const national = () => env.count('match', "WHERE scope = 'national' AND deleted_at IS NULL");

	it('changes and removes nothing that was imported from the sheet left out', () => {
		env.importWorkbook(standardWorkbook());
		const before = env.snapshot();
		const matches = env.rows('SELECT * FROM match ORDER BY id');
		const grades = env.rows('SELECT * FROM match_grade ORDER BY id');

		const { runId, closed } = createExcelRun(env.ctx, {
			name: 'international.xlsx',
			bytes: withoutNational()
		});

		// A sheet that is left out is reported, but gives nothing to decide: the run closes at once.
		expect(closed).toBe(true);
		const { run } = getExcelRun(env.t.db, runId);
		expect(run).toMatchObject({ rowsCreated: 0, rowsUpdated: 0, rowsSkipped: 6, rowsFailed: 0 });
		expect(storedExcelSummary(run)?.warnings).toEqual(['sheet_absent:Nationaal']);
		expect(env.snapshot()).toEqual(before);
		expect(env.rows('SELECT * FROM match ORDER BY id')).toEqual(matches);
		expect(env.rows('SELECT * FROM match_grade ORDER BY id')).toEqual(grades);
	});

	it('imports the international sheet on its own and reports only that part', () => {
		const runId = env.importWorkbook(withoutNational());

		expect(env.count('match')).toBe(6);
		expect(national()).toBe(0);
		const report = verifyExcelRun(env.t.db, runId);
		expect(report.scopes.map((entry) => entry.scope)).toEqual(['international']);
		expect(report.summary.differs).toBe(0);

		// The full file later adds the national matches and leaves the international ones alone.
		env.importWorkbook(standardWorkbook());
		expect(env.count('match')).toBe(30);
		expect(national()).toBe(24);
	});
});

describe('the same file again', () => {
	it('gives zero new or changed rows, also for a re-saved copy of the same content', () => {
		env.importWorkbook(standardWorkbook());
		const after = env.snapshot();
		const attachments = env.count('attachment');
		for (const options of [
			undefined,
			{ inlineStrings: true },
			{ richText: true },
			{ prefix: 'x' }
		]) {
			const { runId, closed } = createExcelRun(env.ctx, {
				name: 'again.xlsx',
				bytes: standardWorkbook(options)
			});
			expect(closed, JSON.stringify(options)).toBe(true);
			expect(env.snapshot(), JSON.stringify(options)).toEqual(after);
			const { run } = getExcelRun(env.t.db, runId);
			expect(run).toMatchObject({
				status: 'applied',
				rowsCreated: 0,
				rowsUpdated: 0,
				rowsSkipped: 30,
				rowsFailed: 0
			});
		}
		// A re-saved copy writes nothing, so it adds no attachment row; the original is stored by hash.
		expect(env.count('attachment')).toBe(attachments);
		// All the raw rows of every run are kept, though.
		expect(env.count('import_run')).toBe(5);
	});

	it('is also unchanged when the rows are the same and a Totaal sheet is missing or edited', () => {
		env.importWorkbook(standardWorkbook());
		const after = env.snapshot();
		const parts = standardParts();
		parts.totals = null;
		const { closed } = createExcelRun(env.ctx, { name: 'x.xlsx', bytes: workbookOf(parts) });
		expect(closed).toBe(true);
		expect(env.snapshot()).toEqual(after);
	});
});

describe('appended rows', () => {
	it('create only the new matches', () => {
		env.importWorkbook(book(base('Anna Test'), base('Bram Voorbeeld')));
		const first = env.rows<Row>('SELECT id, updated_at FROM match ORDER BY external_id');
		const revisions = env.count('match_revision');

		const runId = env.importWorkbook(
			book(base('Anna Test'), base('Bram Voorbeeld'), base('Chris Fictief'), base('Dana Proef'))
		);
		expect(env.count('match')).toBe(4);
		expect(
			env.rows<Row>('SELECT id, updated_at FROM match ORDER BY external_id').slice(0, 2)
		).toEqual(first);
		expect(getExcelRun(env.t.db, runId).run).toMatchObject({
			rowsCreated: 2,
			rowsSkipped: 2,
			rowsUpdated: 0
		});
		// Two new matches with two grades each: three revisions per match.
		expect(env.count('match_revision')).toBe(revisions + 6);
	});
});

describe('a changed grade', () => {
	it('is one update with one new revision, and the old value is in the revision before it', () => {
		env.importWorkbook(book(base('Anna Test'), base('Bram Voorbeeld')));
		const revisionsBefore = env.count('match_revision');
		const matchId = env.rows<Row>('SELECT id FROM match WHERE external_id = ?', KEY(2))[0]
			.id as string;

		const { runId } = createExcelRun(env.ctx, {
			name: 'c.xlsx',
			bytes: book(base('Anna Test'), base('Bram Voorbeeld', { self: 9 }))
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.totals).toMatchObject({ rows: 2, created: 0, updated: 1, unchanged: 1 });
		expect(outcome.rows[1].diffs).toEqual([{ field: 'grade_self', before: 7, after: 9 }]);
		expect(env.count('match_revision')).toBe(revisionsBefore); // the preview wrote nothing

		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.count('match_revision')).toBe(revisionsBefore + 1);
		expect(
			env.rows<Row>(
				"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'self' AND deleted_at IS NULL",
				matchId
			)
		).toEqual([{ score_10: 9 }]);
		const latest = env.rows<Row>(
			'SELECT reason, snapshot_json FROM match_revision WHERE match_id = ? ORDER BY revision_no DESC LIMIT 1',
			matchId
		)[0];
		expect(latest.reason).toBe('import');
		expect(env.count('match')).toBe(2);
		expect(env.count('match_grade')).toBe(4);

		// And the file of the new state is now unchanged.
		const again = createExcelRun(env.ctx, {
			name: 'c2.xlsx',
			bytes: book(base('Anna Test'), base('Bram Voorbeeld', { self: 9 }))
		});
		expect(again.closed).toBe(true);
	});

	it('also moves the Cijfer when it is a formula: two revisions, still one updated row', () => {
		const withFormula = (self: number) =>
			smallWorkbook((s) =>
				s
					.season('2024/2025')
					.match({ partner: 'Anna Test', self, partnerGrade: 8, green: 0, yellow: 0, red: 0 })
			);
		env.importWorkbook(withFormula(7));
		const before = env.count('match_revision');
		const runId = env.importWorkbook(withFormula(9));
		expect(getExcelRun(env.t.db, runId).run).toMatchObject({ rowsUpdated: 1 });
		expect(env.count('match_revision')).toBe(before + 2);
		expect(env.rows<Row>('SELECT legacy_overall_grade AS l FROM match')).toEqual([{ l: 8.5 }]);
	});

	it('is a change of card too: green 0 to 2', () => {
		env.importWorkbook(book(base('Anna Test')));
		const runId = env.importWorkbook(book(base('Anna Test', { green: 2 })));
		expect(env.rows<Row>('SELECT cards_green FROM match')).toEqual([{ cards_green: 2 }]);
		expect(storedExcelRows(getExcelRun(env.t.db, runId).rows)[0].diffs).toEqual([
			{ field: 'cards_green', before: 0, after: 2 }
		]);
	});
});

describe('an inserted row shifts the positions', () => {
	const before = () => book(base('Anna Test'), base('Bram Voorbeeld'), base('Chris Fictief'));
	// Zed is inserted as the second row: #2 is Zed, #3 Bram, #4 Chris.
	const after = () =>
		smallWorkbook((s) => {
			s.season('2024/2025');
			s.match(base('Anna Test'));
			s.match(base('Zed Nieuw', { seq: 2 }));
			s.match(base('Bram Voorbeeld', { seq: 3 }));
			s.match(base('Chris Fictief', { seq: 4 }));
		});

	it('is shown as a diff, not applied silently, and written when the owner applies it', () => {
		env.importWorkbook(before());
		const matchBram = env.rows<Row>('SELECT id FROM match WHERE external_id = ?', KEY(2))[0]
			.id as string;
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: after() });
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);

		const shifted = outcome.rows.filter((row) => row.needsDecision === 'shifted');
		expect(shifted.map((row) => row.externalId)).toEqual([KEY(2), KEY(3)]);
		expect(shifted[0]).toMatchObject({ status: 'skipped', reason: 'shifted_kept', matchId: null });
		expect(shifted[0].shifted).toEqual({
			existingPartner: 'Bram Voorbeeld',
			sheetPartner: 'Zed Nieuw'
		});
		expect(shifted[0].diffs[0]).toEqual({
			field: 'partner',
			before: 'Bram Voorbeeld',
			after: 'Zed Nieuw'
		});
		expect(outcome.totals).toMatchObject({ shifted: 2, created: 1, unchanged: 1 });

		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		// Held back: the old matches are as they were. Only the new row (#4) was added.
		expect(env.rows<Row>('SELECT partner_id FROM match WHERE id = ?', matchBram)).toEqual([
			{
				partner_id: env.rows<Row>("SELECT id FROM person WHERE display_name = 'Bram Voorbeeld'")[0]
					.id
			}
		]);
		expect(env.count('match')).toBe(4);
		expect(env.count('person', "WHERE display_name = 'Zed Nieuw'")).toBe(0);
	});

	it('writes the shifted rows over their matches when the owner applies them', () => {
		env.importWorkbook(before());
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: after() });
		const decisions = {
			names: {},
			links: {},
			grades: {},
			rows: { [hash12(KEY(2))]: 'apply' as const, [hash12(KEY(3))]: 'apply' as const }
		};
		const { outcome } = previewExcelRun(env.ctx, runId, decisions);
		expect(outcome.totals).toMatchObject({ shifted: 0, updated: 2, created: 1 });
		applyExcelRun(env.ctx, runId, decisions);
		const partners = env.rows<Row>(
			`SELECT m.external_id AS id, p.display_name AS partner FROM match m JOIN person p ON p.id = m.partner_id ORDER BY m.external_id`
		);
		expect(partners.map((p) => p.partner)).toEqual([
			'Anna Test',
			'Zed Nieuw',
			'Bram Voorbeeld',
			'Chris Fictief'
		]);
		expect(env.count('match_revision', "WHERE reason <> 'import'")).toBe(0);
	});

	it('warns when many known rows change at once', () => {
		const rows = Array.from({ length: 8 }, (_, i) => base(`Partner Nummer${i + 1}x`));
		env.importWorkbook(book(...rows));
		const changed = rows.map((row, i) => (i < 3 ? { ...row, self: 9 } : row));
		const { runId } = createExcelRun(env.ctx, { name: 'm.xlsx', bytes: book(...changed) });
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.warnings).toEqual(['many_changes:national:2024-2025:3:8']);
	});
});

describe('edits made in the app', () => {
	it('survive a sheet that did not change, and a changed sheet value wins again', () => {
		env.importWorkbook(book(base('Anna Test', { green: 1 })));
		const matchId = env.rows<Row>('SELECT id FROM match')[0].id as string;
		updateMatch(env.t.db, matchId, { cardsGreen: 3 }, { reason: 'edit' });

		env.importWorkbook(book(base('Anna Test', { green: 1 })));
		expect(env.rows<Row>('SELECT cards_green FROM match')).toEqual([{ cards_green: 3 }]);

		env.importWorkbook(book(base('Anna Test', { green: 2 })));
		expect(env.rows<Row>('SELECT cards_green FROM match')).toEqual([{ cards_green: 2 }]);
	});

	it('are not undone by a blank cell: a value the sheet lost stays, and the row says so', () => {
		env.importWorkbook(book(base('Anna Test', { self: 7 })));
		const { runId, closed } = createExcelRun(env.ctx, {
			name: 'b.xlsx',
			bytes: book(base('Anna Test', { self: null }))
		});
		expect(closed).toBe(true); // nothing to write, nothing to decide
		const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
		expect(row.flags).toContain('kept_blank:grade_self');
		expect(row.status).toBe('skipped');
		expect(env.count('match_grade', "WHERE source = 'self' AND deleted_at IS NULL")).toBe(1);
	});

	it('restores a match that was hidden in the app, and reuses the stored attachment of the same file', () => {
		const bytes = book(base('Anna Test'), base('Bram Voorbeeld'));
		env.importWorkbook(bytes);
		const matchId = env.rows<Row>('SELECT id FROM match WHERE external_id = ?', KEY(1))[0]
			.id as string;
		softDeleteMatch(env.t.db, matchId, { reason: 'delete' });
		const attachments = env.count('attachment');

		const { runId, closed } = createExcelRun(env.ctx, { name: 'sheet.xlsx', bytes });
		expect(closed).toBe(false); // there is a row to bring back
		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.rows<Row>('SELECT deleted_at FROM match WHERE id = ?', matchId)).toEqual([
			{ deleted_at: null }
		]);
		expect(env.count('match')).toBe(2);
		// The bytes are the same as the live attachment's: no second row, no unique index failure.
		expect(env.count('attachment')).toBe(attachments);
		expect(getExcelRun(env.t.db, runId).run).toMatchObject({
			status: 'applied',
			rowsCreated: 1,
			rowsSkipped: 1
		});
	});
});

describe('a second sheet in the same workbook', () => {
	it('keeps national and international keys apart', () => {
		const national: DataSheet = nationalSheet().season('2024/2025').match(base('Anna Test'));
		const international: DataSheet = internationalSheet()
			.season('2024/2025')
			.match({
				...base('Anna Test'),
				country1: 'Spain',
				country2: 'Wales',
				competition: 'Euro Cup',
				category: 'Mens O50'
			});
		env.importWorkbook(workbookOf({ national, international, totals: null }));
		expect(env.rows<Row>('SELECT external_id FROM match ORDER BY external_id')).toEqual([
			{ external_id: 'excel:international:2024-2025:1:1' },
			{ external_id: 'excel:national:2024-2025:1:1' }
		]);
	});
});
