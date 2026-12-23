// Linking sheet rows to matches that the feedback PDFs created: same season, same partner, grades
// that agree. A linked row adds cards and the grade sources the match lacks and flags differences,
// and never changes a PDF grade. Matches come from the PDF importer itself (forms built in code).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { restoreMatch, softDeleteMatch, updateMatch } from '../../src/lib/server/db/matches';
import {
	applyExcelRun,
	createExcelRun,
	getExcelRun,
	previewExcelRun,
	storedExcelRows
} from '../../src/lib/server/import/excel/lifecycle';
import { hash12 } from '../../src/lib/server/import/execute';
import { applyRun, createUploadRun } from '../../src/lib/server/import/runs';
import { InvalidDecisionError, NO_DECISIONS } from '../../src/lib/server/import/types';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import { smallWorkbook } from '../helpers/excel-fixture';
import { buildFormPdf, type FormOptions } from '../helpers/refassist-pdf';

const OWNER = 'Test Umpire';
const PARTNER = 'Test Partner';
const PEOPLE = { umpire1: PARTNER, umpire2: OWNER, coach: 'Test Coach' };

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

type Row = Record<string, unknown>;

async function importPdf(options: Partial<FormOptions> = {}): Promise<string> {
	const bytes = buildFormPdf({
		kind: 'self',
		template: 'T2',
		author: OWNER,
		people: PEOPLE,
		...options
	});
	const { runId, closed } = await createUploadRun(env.ctx, [{ name: 'self.pdf', bytes }]);
	if (!closed) applyRun(env.ctx, runId, NO_DECISIONS);
	return env.rows<Row>('SELECT id FROM match ORDER BY created_at DESC, id DESC LIMIT 1')[0]
		.id as string;
}

/** The self grade the PDF importer stored, rounded the way a sheet would show it. */
function selfOf(matchId: string): number {
	const score = env.rows<Row>(
		"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'self'",
		matchId
	)[0].score_10 as number;
	return Math.round(score * 100) / 100;
}

const SEASON = '2026/2027';
const KEY = 'excel:national:2026-2027:1:1';
const ref = (key = KEY) => hash12(key);

function sheet(...rows: Array<Record<string, unknown>>): Uint8Array {
	return smallWorkbook((s) => {
		s.season(SEASON);
		for (const row of rows) s.match({ partner: PARTNER, green: 1, yellow: 0, red: 0, ...row });
	});
}

describe('a row that agrees with a PDF match', () => {
	it('is linked: cards and missing grade sources are added, the PDF grade and source stay', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		const pdfGrade = env.rows<Row>(
			"SELECT * FROM match_grade WHERE match_id = ? AND source = 'self'",
			matchId
		)[0];
		const before = env.snapshot();

		const runId = env.importWorkbook(sheet({ self, partnerGrade: 8 }));

		expect(env.count('match')).toBe(1); // no new match
		const after = env.rows<Row>('SELECT * FROM match WHERE id = ?', matchId)[0];
		expect(after).toMatchObject({
			source: 'refassist_pdf',
			cards_green: 1,
			cards_yellow: 0,
			cards_red: 0
		});
		expect(after.legacy_overall_grade).toBeCloseTo((self + 8) / 2, 5);
		// The PDF grade is untouched; the sheet's Collega grade, which the PDFs lack, is added.
		expect(
			env.rows<Row>(
				"SELECT * FROM match_grade WHERE match_id = ? AND source = 'self' AND deleted_at IS NULL",
				matchId
			)
		).toEqual([pdfGrade]);
		expect(
			env.rows<Row>(
				"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'partner'",
				matchId
			)
		).toEqual([{ score_10: 8 }]);
		expect(env.count('match_grade')).toBe(before.match_grade + 1);
		expect(env.count('match_revision', "WHERE reason = 'import'")).toBeGreaterThan(
			before.match_revision
		);
		expect(env.count('person')).toBe(before.person);

		const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
		expect(row).toMatchObject({ status: 'updated', target: 'linked', matchId });
		expect(row.diffs.map((d) => d.field)).toEqual(
			expect.arrayContaining([
				'cards_green',
				'cards_yellow',
				'cards_red',
				'legacy',
				'grade_partner'
			])
		);
		expect(row.flags).toEqual([]);
	});

	it('is recognised again on the next import through the ledger: zero changes', async () => {
		const matchId = await importPdf();
		const bytes = sheet({ self: selfOf(matchId), partnerGrade: 8 });
		env.importWorkbook(bytes);
		const after = env.snapshot();

		const { runId, closed } = createExcelRun(env.ctx, { name: 'again.xlsx', bytes });
		expect(closed).toBe(true);
		expect(env.snapshot()).toEqual(after);
		const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
		expect(row).toMatchObject({
			status: 'skipped',
			reason: 'unchanged',
			target: 'linked',
			matchId
		});
		// A third file with another row must not take the linked match.
		expect(env.count('match')).toBe(1);
	});

	it('keeps a different card the owner or an earlier import filled, and flags it', async () => {
		const matchId = await importPdf();
		updateMatch(env.t.db, matchId, { cardsGreen: 2, cardsYellow: null }, { reason: 'edit' });
		const runId = env.importWorkbook(sheet({ self: selfOf(matchId) }));
		expect(
			env.rows<Row>('SELECT cards_green, cards_yellow, cards_red FROM match WHERE id = ?', matchId)
		).toEqual([{ cards_green: 2, cards_yellow: 0, cards_red: 0 }]);
		const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
		expect(row.flags).toContain('kept_differs:cards_green');
	});
});

describe('a row whose linked PDF match was deleted', () => {
	it('is held on the next upload: no second match, until the match is restored', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		env.importWorkbook(sheet({ self, partnerGrade: 8 }));
		softDeleteMatch(env.t.db, matchId, { reason: 'delete' });
		const before = env.snapshot();

		// The same file, and a changed one: neither may make a match for this row.
		for (const bytes of [sheet({ self, partnerGrade: 8 }), sheet({ self, partnerGrade: 7 })]) {
			const runId = env.importWorkbook(bytes);
			const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
			expect(row).toMatchObject({ status: 'skipped', reason: 'linked_deleted', matchId: null });
			expect(row.flags).toContain('linked_deleted');
			expect(env.snapshot()).toEqual(before);
		}
		expect(env.count('match')).toBe(1);

		restoreMatch(env.t.db, matchId);
		const runId = env.importWorkbook(sheet({ self, partnerGrade: 7 }));
		const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
		expect(row).toMatchObject({ target: 'linked', matchId });
		expect(env.count('match')).toBe(1);
	});
});

describe('a row that does not agree', () => {
	it('becomes a new match, with the PDF match offered as a near choice', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		const different = self > 5 ? self - 3 : self + 3;
		const { runId } = createExcelRun(env.ctx, {
			name: 's.xlsx',
			bytes: sheet({ self: different })
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		const [row] = outcome.rows;
		expect(row).toMatchObject({ target: 'new', status: 'created', needsDecision: null });
		expect(row.links).toHaveLength(1);
		expect(row.links[0]).toMatchObject({ matchId, tier: 'near', partnerName: PARTNER });
		expect(row.links[0].grades).toEqual([
			{ source: 'self', sheet: different, existing: expect.any(Number), equal: false }
		]);
	});

	it('is linked when the owner chooses the near match, and the PDF grade difference is flagged and kept', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		const different = self > 5 ? self - 3 : self + 3;
		const pdfScore = env.rows<Row>(
			"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'self'",
			matchId
		)[0].score_10;
		const { runId } = createExcelRun(env.ctx, {
			name: 's.xlsx',
			bytes: sheet({ self: different })
		});
		const decisions = { names: {}, links: { [ref()]: matchId }, grades: {} };
		const { outcome } = previewExcelRun(env.ctx, runId, decisions);
		expect(outcome.rows[0]).toMatchObject({ target: 'linked', chosenLink: matchId });
		expect(outcome.rows[0].flags).toContain('kept_differs:grade_self');
		applyExcelRun(env.ctx, runId, decisions);
		expect(env.count('match')).toBe(1);
		expect(
			env.rows<Row>(
				"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'self'",
				matchId
			)
		).toEqual([{ score_10: pdfScore }]);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', matchId)).toEqual([
			{ cards_green: 1 }
		]);
	});

	it('refuses a link decision for a match that is not a candidate', async () => {
		await importPdf();
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: sheet({ self: 3 }) });
		const decisions = {
			names: {},
			links: { [ref()]: '0190c0de-0000-7000-8000-000000000000' },
			grades: {}
		};
		expect(() => previewExcelRun(env.ctx, runId, decisions)).toThrow(InvalidDecisionError);
		expect(env.count('match')).toBe(1);
	});
});

describe('rows that cannot have one match each', () => {
	it('gives no default when two PDF matches qualify for one row: a new match and a decision', async () => {
		const first = await importPdf();
		const second = await importPdf({ start: '20-09-2026 10:30' });
		expect(selfOf(first)).toBe(selfOf(second));
		const { runId } = createExcelRun(env.ctx, {
			name: 's.xlsx',
			bytes: sheet({ self: selfOf(first) })
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		const [row] = outcome.rows;
		expect(row).toMatchObject({ target: 'new', needsDecision: 'link', chosenLink: null });
		expect(row.links.map((l) => l.tier)).toEqual(['strict', 'strict']);
		expect(outcome.totals.needsDecision).toBe(1);

		// The owner picks one of them.
		const decisions = { names: {}, links: { [ref()]: second }, grades: {} };
		applyExcelRun(env.ctx, runId, decisions);
		expect(env.count('match')).toBe(2);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', second)).toEqual([
			{ cards_green: 1 }
		]);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', first)).toEqual([
			{ cards_green: null }
		]);
	});

	it('gives neither of two rows the one match they both want', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: sheet({ self }, { self }) });
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.rows.map((r) => [r.target, r.needsDecision])).toEqual([
			['new', 'link'],
			['new', 'link']
		]);
		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.count('match')).toBe(3);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', matchId)).toEqual([
			{ cards_green: null }
		]);
	});

	it('refuses to give one match to two rows when the owner chooses it twice', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		const { runId } = createExcelRun(env.ctx, { name: 's.xlsx', bytes: sheet({ self }, { self }) });
		const decisions = {
			names: {},
			links: {
				[ref('excel:national:2026-2027:1:1')]: matchId,
				[ref('excel:national:2026-2027:2:1')]: matchId
			},
			grades: {}
		};
		expect(() => previewExcelRun(env.ctx, runId, decisions)).toThrow(InvalidDecisionError);
	});

	it('can be told to make a new match although one qualifies (row decision "new")', async () => {
		const matchId = await importPdf();
		const { runId } = createExcelRun(env.ctx, {
			name: 's.xlsx',
			bytes: sheet({ self: selfOf(matchId) })
		});
		const decisions = { names: {}, links: {}, grades: {}, rows: { [ref()]: 'new' as const } };
		applyExcelRun(env.ctx, runId, decisions);
		expect(env.count('match')).toBe(2);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', matchId)).toEqual([
			{ cards_green: null }
		]);
	});

	it('does not depend on the order of the rows', async () => {
		const a = await importPdf();
		const b = await importPdf({
			start: '20-09-2026 10:30',
			home: 'Test HC Gamma JO14-1',
			away: 'Test HC Delta JO14-2'
		});
		const self = selfOf(a);
		// Give the second match another self grade through the repository, so that each row has one match.
		env.t.sqlite
			.prepare("UPDATE match_grade SET score_10 = ? WHERE match_id = ? AND source = 'self'")
			.run(self > 5 ? self - 2 : self + 2, b);
		const outcomeOf = (rows: Array<Record<string, unknown>>) => {
			const { runId } = createExcelRun(env.ctx, { name: 'o.xlsx', bytes: sheet(...rows) });
			const result = previewExcelRun(env.ctx, runId, NO_DECISIONS).outcome;
			return result.rows.map((r) => [r.partner, r.grades[0].score10, r.chosenLink]);
		};
		const rowA = { self, yellow: 0 };
		const rowB = { self: self > 5 ? self - 2 : self + 2, yellow: 0 };
		const forward = outcomeOf([rowA, rowB]);
		const backward = outcomeOf([rowB, rowA]);
		expect(forward.map((r) => r[2]).sort()).toEqual([a, b].sort());
		expect(backward.map((r) => r[2]).sort()).toEqual([a, b].sort());
		expect(forward[0][2]).toBe(backward[1][2]);
		expect(forward[1][2]).toBe(backward[0][2]);
	});
});

describe('a row whose key was linked before and now names another partner', () => {
	// A row inserted above it moved the numbers: what stands under the key now is another match.
	const OTHER = 'Test Other';

	async function linked() {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		env.importWorkbook(sheet({ self, partnerGrade: 8 }));
		const people = env.count('person');
		const shifted = sheet({ partner: OTHER, self, partnerGrade: 5, coach: 6, green: 3 });
		const { runId } = createExcelRun(env.ctx, { name: 'shifted.xlsx', bytes: shifted });
		return { matchId, people, runId };
	}

	const gradesOf = (matchId: string) =>
		env.rows<Row>(
			'SELECT source FROM match_grade WHERE match_id = ? AND deleted_at IS NULL ORDER BY source',
			matchId
		);

	it('is held back, shown as a decision, and writes nothing onto the PDF match', async () => {
		const { matchId, people, runId } = await linked();
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		const [row] = outcome.rows;
		expect(row).toMatchObject({
			target: 'linked',
			status: 'skipped',
			reason: 'shifted_kept',
			needsDecision: 'shifted',
			matchId: null,
			shifted: { existingPartner: PARTNER, sheetPartner: OTHER }
		});
		// What applying would add is shown; the partner stays the PDF match's.
		expect(row.diffs).toEqual([{ field: 'grade_coach', before: null, after: 6 }]);
		expect(row.flags).toContain('kept_differs:partner');
		expect(outcome.totals).toMatchObject({ shifted: 1, created: 0, updated: 0, needsDecision: 1 });

		const before = env.snapshot();
		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.snapshot()).toEqual(before);
		expect(gradesOf(matchId)).toEqual([{ source: 'partner' }, { source: 'self' }]);
		expect(env.count('person')).toBe(people);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', matchId)).toEqual([
			{ cards_green: 1 }
		]);
	});

	it('is written, filling only what is empty and keeping the partner, when the owner applies it', async () => {
		const { matchId, people, runId } = await linked();
		const decisions = { names: {}, links: {}, grades: {}, rows: { [ref()]: 'apply' as const } };
		const { outcome } = previewExcelRun(env.ctx, runId, decisions);
		expect(outcome.rows[0]).toMatchObject({ status: 'updated', target: 'linked', matchId });
		expect(outcome.rows[0].flags).toContain('kept_differs:partner');
		applyExcelRun(env.ctx, runId, decisions);

		expect(gradesOf(matchId)).toEqual([
			{ source: 'coach' },
			{ source: 'partner' },
			{ source: 'self' }
		]);
		// The Collega grade and the cards the sheet gave before stay: only empty fields are filled.
		expect(
			env.rows<Row>(
				"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'partner' AND deleted_at IS NULL",
				matchId
			)
		).toEqual([{ score_10: 8 }]);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', matchId)).toEqual([
			{ cards_green: 1 }
		]);
		expect(env.count('person')).toBe(people);
		expect(env.count('match')).toBe(1);
	});
});

describe('undo of a run that linked a PDF match', () => {
	it('lets the same file fill the cards and the grade again when a run that wrote nothing came between', async () => {
		const matchId = await importPdf();
		const bytes = sheet({ self: selfOf(matchId), partnerGrade: 8 });
		const { undoExcelRun } = await import('../../src/lib/server/import/excel/lifecycle');
		const first = env.importWorkbook(bytes);
		// The same file again: nothing to write, so the run closes at once; its row still names the match.
		expect(createExcelRun(env.ctx, { name: 'again.xlsx', bytes }).closed).toBe(true);
		undoExcelRun(env.ctx, first);
		expect(
			env.rows<Row>('SELECT cards_green, legacy_overall_grade FROM match WHERE id = ?', matchId)
		).toEqual([{ cards_green: null, legacy_overall_grade: null }]);

		const again = createExcelRun(env.ctx, { name: 'third.xlsx', bytes });
		expect(again.closed).toBe(false);
		applyExcelRun(env.ctx, again.runId, NO_DECISIONS);
		expect(env.rows<Row>('SELECT cards_green FROM match WHERE id = ?', matchId)).toEqual([
			{ cards_green: 1 }
		]);
		expect(
			env.rows<Row>(
				"SELECT score_10 FROM match_grade WHERE match_id = ? AND source = 'partner' AND deleted_at IS NULL",
				matchId
			)
		).toEqual([{ score_10: 8 }]);
		expect(env.count('match')).toBe(1);
		const [row] = storedExcelRows(getExcelRun(env.t.db, again.runId).rows);
		expect(row).toMatchObject({ status: 'updated', target: 'linked', matchId });
	});

	it('puts the cards and the added grade back and keeps the PDF grade', async () => {
		const matchId = await importPdf();
		const self = selfOf(matchId);
		const { undoExcelRun } = await import('../../src/lib/server/import/excel/lifecycle');
		const runId = env.importWorkbook(sheet({ self, partnerGrade: 8 }));
		undoExcelRun(env.ctx, runId);
		expect(
			env.rows<Row>(
				'SELECT cards_green, cards_yellow, cards_red, deleted_at, legacy_overall_grade FROM match WHERE id = ?',
				matchId
			)
		).toEqual([
			{
				cards_green: null,
				cards_yellow: null,
				cards_red: null,
				deleted_at: null,
				legacy_overall_grade: null
			}
		]);
		expect(
			env.rows<Row>(
				'SELECT source FROM match_grade WHERE match_id = ? AND deleted_at IS NULL',
				matchId
			)
		).toEqual([{ source: 'self' }]);
		expect(env.count('match_grade', "WHERE source = 'partner' AND deleted_at IS NOT NULL")).toBe(1);
	});
});
