// The Excel import end to end on a real migrated database: what a row becomes, that the preview
// writes nothing and equals what a confirmation does, tournament grades, names and failed rows.
// Every workbook is built in code (tests/helpers/xlsx.ts) and every name is fictional.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	applyExcelRun,
	createExcelRun,
	getExcelRun,
	previewExcelRun,
	storedExcelRows,
	storedExcelSummary
} from '../../src/lib/server/import/excel/lifecycle';
import { nameRefId } from '../../src/lib/server/import/execute';
import { storedPathFor } from '../../src/lib/server/import/storage';
import { NO_DECISIONS } from '../../src/lib/server/import/types';
import { EXPECTED, smallWorkbook, standardWorkbook } from '../helpers/excel-fixture';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

type Row = Record<string, unknown>;

describe('the standard workbook becomes matches', () => {
	let runId: string;
	beforeEach(() => {
		runId = env.importWorkbook(standardWorkbook());
	});

	it('creates one match per sheet row and one person per partner', () => {
		expect(env.count('match', "WHERE source = 'excel'")).toBe(30);
		expect(env.count('match', "WHERE scope = 'national'")).toBe(24);
		expect(env.count('match', "WHERE scope = 'international'")).toBe(6);
		expect(env.count('person')).toBe(5);
		expect(
			env
				.rows<Row>('SELECT display_name FROM person ORDER BY display_name')
				.map((p) => p.display_name)
		).toEqual(['Anna Test', 'Bram Voorbeeld', 'Chris Fictief', 'Dana Proef', 'Eva Nepnaam']);
	});

	it('gives a national match its key, number, cards, partner and the sheet grade, and no date or teams', () => {
		const [first] = env.rows<Row>(
			`SELECT m.*, p.display_name AS partner, s.label AS season
			   FROM match m JOIN person p ON p.id = m.partner_id JOIN season s ON s.id = m.season_id
			  WHERE m.external_id = 'excel:national:2024-2025:1:1'`
		);
		expect(first).toMatchObject({
			source: 'excel',
			scope: 'national',
			season: '2024-2025',
			seq_in_season: 1,
			partner: 'Anna Test',
			cards_green: 1,
			cards_yellow: 0,
			cards_red: 0,
			legacy_overall_grade: 7.75,
			status: 'played',
			role: 'umpire',
			match_date: null,
			kickoff_at: null,
			home_team_id: null,
			away_team_id: null,
			venue_id: null,
			discipline: null,
			competition_id: null,
			home_country: null
		});
		expect(first.deleted_at).toBeNull();
	});

	it('keeps zero cards as 0 and never turns an unknown one into 0', () => {
		const totals = env.rows<Row>(
			"SELECT sum(cards_green) AS g, sum(cards_yellow) AS y, sum(cards_red) AS r FROM match WHERE scope = 'national'"
		)[0];
		expect(totals).toEqual({
			g: EXPECTED.national.cards.green,
			y: EXPECTED.national.cards.yellow,
			r: EXPECTED.national.cards.red
		});
		expect(
			env.count('match', 'WHERE cards_green IS NULL OR cards_yellow IS NULL OR cards_red IS NULL')
		).toBe(0);
	});

	it('writes one match_grade per non-empty grade cell, with the form data of its formula', () => {
		// national: 8 rows x 2 + 8 x 3 + 4 x 2 + 4 x 2 = 56; international: two rows with a Zelf.
		expect(env.count('match_grade')).toBe(58);
		const grade = (externalId: string, source: string) =>
			env.rows<Row>(
				`SELECT g.* FROM match_grade g JOIN match m ON m.id = g.match_id
				  WHERE m.external_id = ? AND g.source = ?`,
				externalId,
				source
			)[0];
		expect(grade('excel:national:2024-2025:1:1', 'self')).toMatchObject({
			score_10: 7.5,
			form_version: 'v1_1to3',
			raw_total: 9,
			raw_max: 12,
			item_scores_json: null
		});
		expect(grade('excel:national:2024-2025:1:1', 'partner')).toMatchObject({
			score_10: 8,
			form_version: null,
			raw_total: null,
			raw_max: null
		});
		expect(grade('excel:national:2024-2025:9:1', 'self')).toMatchObject({
			score_10: 8,
			form_version: 'v2_1to5',
			raw_total: 16,
			raw_max: 20
		});
		expect(grade('excel:national:2024-2025:9:1', 'coach')).toMatchObject({
			score_10: 8.4,
			form_version: 'v2_1to5',
			raw_total: 21,
			raw_max: 25,
			item_scores_json: '[5,4,4,4,4]'
		});
		expect(grade('excel:national:2024-2025:9:1', 'home_team')).toMatchObject({
			score_10: 8,
			form_version: 'v2_1to5',
			raw_total: 12,
			raw_max: 15
		});
		expect(grade('excel:international:2025-2026:2:1', 'self')).toMatchObject({
			score_10: 7,
			item_scores_json: '[3,4,4,3]',
			raw_total: 14,
			raw_max: 20
		});
		// An empty cell is an absent row: the first row has no coach grade.
		expect(grade('excel:national:2024-2025:1:1', 'coach')).toBeUndefined();
		expect(env.count('match_grade', 'WHERE score_10 IS NULL OR score_10 < 1')).toBe(0);
	});

	it('fills the international fields (trimmed), the competition and the category', () => {
		const [row] = env.rows<Row>(
			`SELECT m.*, c.name AS competition, c.scope AS competition_scope
			   FROM match m JOIN competition c ON c.id = m.competition_id
			  WHERE m.external_id = 'excel:international:2025-2026:1:1'`
		);
		expect(row).toMatchObject({
			home_country: 'Canada',
			away_country: 'Spain',
			competition: 'Master World Cup',
			competition_scope: 'international',
			category: 'Mens O50',
			legacy_overall_grade: 7.4,
			discipline: null,
			match_date: null
		});
	});

	it('writes one tournament grade for the Cijfer typed on every Master World Cup row, and none for the Friendlies', () => {
		const grades = env.rows<Row>(
			`SELECT t.score_10, t.source, c.name, s.label FROM tournament_grade t
			   JOIN competition c ON c.id = t.competition_id JOIN season s ON s.id = t.season_id`
		);
		expect(grades).toEqual([
			{
				score_10: 7.4,
				source: 'tournament_committee',
				name: 'Master World Cup',
				label: '2025-2026'
			}
		]);
		// The per-match Zelf of an international row stays a match grade.
		expect(
			env.count(
				'match_grade',
				"WHERE match_id IN (SELECT id FROM match WHERE scope = 'international')"
			)
		).toBe(2);
	});

	it('writes a match_revision with reason import for every created match', () => {
		expect(env.count('match_revision', "WHERE reason <> 'import'")).toBe(0);
		const perMatch = env.rows<Row>(
			`SELECT m.external_id, count(r.id) AS n FROM match m JOIN match_revision r ON r.match_id = m.id
			  GROUP BY m.id`
		);
		expect(perMatch).toHaveLength(30);
		expect(perMatch.every((entry) => (entry.n as number) >= 1)).toBe(true);
		const first = perMatch.find((entry) => entry.external_id === 'excel:national:2024-2025:1:1');
		expect(first?.n).toBe(3); // the match and its two grades
	});

	it('keeps the run, every raw row (structural and Totaal rows too) and the original file', () => {
		const { run, rows } = getExcelRun(env.t.db, runId);
		expect(run).toMatchObject({ source: 'excel', status: 'applied', filename: 'sheet.xlsx' });
		expect(run.fileSha256).toMatch(/^[0-9a-f]{64}$/);
		expect(run.rowsTotal).toBe(30);
		expect(run.rowsCreated).toBe(30);
		const byKind = (kind: string) => rows.filter((row) => JSON.parse(row.rawJson).kind === kind);
		expect(byKind('match')).toHaveLength(30);
		expect(byKind('header')).toHaveLength(2);
		expect(byKind('season')).toHaveLength(3);
		expect(byKind('totals').length).toBeGreaterThan(30);
		expect(
			byKind('totals').every((row) => row.status === 'skipped' && row.sheet?.startsWith('Totaal'))
		).toBe(true);
		const totalsRow = byKind('totals').find((row) =>
			JSON.parse(row.rawJson).cells.some(
				(c: { f: string | null }) => c.f === '=AVERAGE(Nationaal!B3:B21)'
			)
		);
		expect(totalsRow).toBeDefined();
		expect(rows.every((row) => row.sourceKey && row.sheet)).toBe(true);

		const attachments = env.rows<Row>('SELECT * FROM attachment');
		expect(attachments).toHaveLength(1);
		expect(attachments[0]).toMatchObject({
			source: 'excel',
			sha256: run.fileSha256,
			filename: 'sheet.xlsx'
		});
		expect(existsSync(join(env.dir, storedPathFor(run.fileSha256!, 'xlsx')))).toBe(true);
		expect(attachments[0].stored_path).toBe(storedPathFor(run.fileSha256!, 'xlsx'));
	});

	it('stores what the owner saw in the run, and an import.applied audit row with scope excel', () => {
		const { run, rows } = getExcelRun(env.t.db, runId);
		const summary = storedExcelSummary(run)!;
		expect(summary.totals).toMatchObject({ rows: 30, created: 30, failed: 0, tournamentGrades: 1 });
		expect(summary.tournaments.map((t) => [t.competition, t.status])).toEqual(
			expect.arrayContaining([
				['Master World Cup', 'created'],
				['Friendly', 'mixed']
			])
		);
		const stored = storedExcelRows(rows);
		expect(stored).toHaveLength(30);
		expect(stored[0]).toMatchObject({ status: 'created', target: 'new', partner: 'Anna Test' });
		const audit = env.rows<Row>("SELECT * FROM audit_log WHERE action = 'import.applied'");
		expect(audit).toHaveLength(1);
		expect(JSON.parse(audit[0].detail_json as string)).toEqual({ scope: 'excel', count: 30 });
	});
});

describe('the preview', () => {
	it('writes nothing, and reports exactly what a confirmation then does', () => {
		const { runId, closed } = createExcelRun(env.ctx, {
			name: 'sheet.xlsx',
			bytes: standardWorkbook()
		});
		expect(closed).toBe(false);
		const before = env.snapshot();
		expect(before).toMatchObject({
			match: 0,
			match_grade: 0,
			tournament_grade: 0,
			person: 0,
			attachment: 0,
			match_revision: 0
		});
		expect(env.count('import_row')).toBeGreaterThan(30);
		expect(getExcelRun(env.t.db, runId).run.status).toBe('previewed');

		const preview = previewExcelRun(env.ctx, runId, NO_DECISIONS).outcome;
		expect(preview.totals).toMatchObject({
			rows: 30,
			created: 30,
			updated: 0,
			unchanged: 0,
			failed: 0,
			tournamentGrades: 1
		});
		expect(env.snapshot()).toEqual(before);

		const applied = applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(applied.totals).toEqual(preview.totals);
		expect(applied.rows.map((r) => [r.rowNo, r.status, r.target, r.diffs.length])).toEqual(
			preview.rows.map((r) => [r.rowNo, r.status, r.target, r.diffs.length])
		);
		expect(env.count('match')).toBe(30);
	});
});

describe('rows that cannot be imported', () => {
	it('keeps a row before any season row as a failed raw row and imports the rest', () => {
		const bytes = smallWorkbook((sheet) => {
			sheet.match({ partner: 'Anna Test', self: 8, green: 0, yellow: 0, red: 0 });
			sheet
				.season('2024/2025')
				.match({ partner: 'Bram Voorbeeld', self: 7, green: 0, yellow: 0, red: 0 });
		});
		const runId = env.importWorkbook(bytes);
		expect(env.count('match')).toBe(1);
		expect(env.count('person')).toBe(1);
		const failed = env.rows<Row>("SELECT * FROM import_row WHERE status = 'failed'");
		expect(failed).toHaveLength(1);
		expect(failed[0]).toMatchObject({ error: 'no_season', match_id: null });
		expect(JSON.parse(failed[0].raw_json as string)).toMatchObject({
			kind: 'failed',
			code: 'no_season'
		});
		const run = getExcelRun(env.t.db, runId).run;
		expect(run).toMatchObject({ rowsTotal: 2, rowsCreated: 1, rowsFailed: 1 });
	});

	it('does not turn a typed 0 or an out of range grade into a grade, and flags it', () => {
		const runId = env.importWorkbook(
			smallWorkbook((sheet) => {
				sheet.season('2024/2025').match({
					partner: 'Anna Test',
					self: 0,
					partnerGrade: 11,
					coach: 7,
					green: 0,
					yellow: 0,
					red: 0
				});
			})
		);
		expect(env.rows<Row>('SELECT source, score_10 FROM match_grade')).toEqual([
			{ source: 'coach', score_10: 7 }
		]);
		const [row] = storedExcelRows(getExcelRun(env.t.db, runId).rows);
		expect(row.flags).toEqual(
			expect.arrayContaining(['grade_out_of_range:self', 'grade_out_of_range:partner'])
		);
	});

	it('refuses a workbook without the data sheets and writes nothing', () => {
		expect(() =>
			createExcelRun(env.ctx, { name: 'x.xlsx', bytes: new Uint8Array([1, 2, 3]) })
		).toThrow();
		expect(env.count('import_run')).toBe(0);
		expect(env.count('import_row')).toBe(0);
		expect(env.count('match')).toBe(0);
	});
});

describe('partner names', () => {
	const sheetWith = (...partners: Array<string | null>) =>
		smallWorkbook((sheet) => {
			sheet.season('2024/2025');
			for (const partner of partners) {
				sheet.match({ partner, self: 8, green: 0, yellow: 0, red: 0 });
			}
		});

	it('resolves case, spacing and trailing-space variants silently to one person', () => {
		const runId = env.importWorkbook(
			sheetWith('Anna Test', 'anna test', 'Anna   Test ', 'ANNA TEST')
		);
		expect(env.count('person')).toBe(1);
		expect(env.count('match', 'WHERE partner_id IS NOT NULL')).toBe(4);
		expect(storedExcelSummary(getExcelRun(env.t.db, runId).run)!.names).toEqual([
			expect.objectContaining({ printed: 'Anna Test', action: 'created', candidates: [], uses: 4 })
		]);
	});

	it('ignores the (blank) artefact: no partner, no person', () => {
		env.importWorkbook(sheetWith('(blank)', null));
		expect(env.count('person')).toBe(0);
		expect(env.count('match', 'WHERE partner_id IS NULL')).toBe(2);
	});

	it('offers a typo of an existing name, defaults to a new person and needs the owner for anything else', () => {
		env.importWorkbook(sheetWith('Anna Test'));
		const { runId } = createExcelRun(env.ctx, {
			name: 'two.xlsx',
			bytes: sheetWith('Anna Test', 'Anna Tets')
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.names).toHaveLength(1);
		expect(outcome.names[0]).toMatchObject({
			printed: 'Anna Tets',
			action: 'created',
			choice: 'new'
		});
		expect(outcome.names[0].candidates.map((c) => c.displayName)).toEqual(['Anna Test']);
		expect(outcome.totals.needsDecision).toBe(1);
		// Confirming without a decision makes a new person.
		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.count('person')).toBe(2);
	});

	it('stores an alias when the owner says "same as", and resolves it silently next time', () => {
		env.importWorkbook(sheetWith('Anna Test'));
		const anna = env.rows<Row>("SELECT id FROM person WHERE display_name = 'Anna Test'")[0]
			.id as string;
		const { runId } = createExcelRun(env.ctx, {
			name: 'two.xlsx',
			bytes: sheetWith('Anna Test', 'Anna Tets')
		});
		const decisions = {
			names: { [nameRefId('person', 'Anna Tets')]: anna },
			links: {},
			grades: {}
		};
		const { outcome } = previewExcelRun(env.ctx, runId, decisions);
		expect(outcome.names[0]).toMatchObject({ action: 'alias', choice: anna });
		expect(env.count('person_alias')).toBe(0); // the preview wrote nothing
		applyExcelRun(env.ctx, runId, decisions);
		expect(env.count('person')).toBe(1);
		expect(env.rows<Row>('SELECT alias, normalized_alias FROM person_alias')).toEqual([
			{ alias: 'Anna Tets', normalized_alias: 'anna tets' }
		]);
		expect(env.count('match', `WHERE partner_id = '${anna}'`)).toBe(2);

		// The next file with the same typo resolves without asking.
		const next = createExcelRun(env.ctx, {
			name: 'three.xlsx',
			bytes: sheetWith('Anna Test', 'Anna Tets', 'Anna Tets')
		});
		const again = previewExcelRun(env.ctx, next.runId, NO_DECISIONS).outcome;
		// Rows that keep their partner do not resolve the name again; the new row does, silently.
		expect(again.names.map((name) => [name.printed, name.action])).toEqual([
			['Anna Tets', 'existing']
		]);
		expect(again.names.every((name) => name.candidates.length === 0)).toBe(true);
		expect(again.totals.needsDecision).toBe(0);
	});

	it('refuses a decision that names a person who is not a candidate', () => {
		env.importWorkbook(sheetWith('Anna Test'));
		const { runId } = createExcelRun(env.ctx, {
			name: 'two.xlsx',
			bytes: sheetWith('Anna Test', 'Anna Tets')
		});
		const bogus = {
			names: { [nameRefId('person', 'Anna Tets')]: '0190c0de-0000-7000-8000-000000000000' },
			links: {},
			grades: {}
		};
		expect(() => previewExcelRun(env.ctx, runId, bogus)).toThrow(/Not a candidate/);
	});

	it('lists two similar new names of one file as a warning (probably a typo)', () => {
		const { runId } = createExcelRun(env.ctx, {
			name: 'typos.xlsx',
			bytes: sheetWith('Bram Voorbeeld', 'Bram Voorbeelt', 'Chris Fictief')
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.warnings).toEqual(['similar_names:Bram Voorbeeld|Bram Voorbeelt']);
	});
});

describe('tournament grades', () => {
	const international = (rows: Array<Record<string, unknown>>) =>
		smallWorkbook(
			(sheet) => {
				sheet
					.season('2025/2026')
					.match({ partner: 'Anna Test', self: 8, green: 0, yellow: 0, red: 0 });
			},
			{
				international: (sheet) => {
					sheet.season('2025/2026');
					for (const row of rows) {
						sheet.match({
							partner: 'Anna Test',
							country1: 'Spain',
							country2: 'Wales',
							category: 'Mens O50',
							green: 0,
							yellow: 0,
							red: 0,
							...row
						});
					}
				}
			}
		);

	it('is not written when the typed values differ, and is reported', () => {
		const { runId } = createExcelRun(env.ctx, {
			name: 'i.xlsx',
			bytes: international([
				{ competition: 'Euro Cup', cijfer: 7 },
				{ competition: 'Euro Cup', cijfer: 8 }
			])
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.tournaments).toEqual([
			{
				competition: 'Euro Cup',
				season: '2025-2026',
				status: 'mixed',
				score10: null,
				existing: null,
				rows: 2
			}
		]);
		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.count('tournament_grade')).toBe(0);
	});

	it('keeps one competition for spellings of a tournament that differ in case and spacing', () => {
		env.importWorkbook(
			international([
				{ competition: 'Euro Cup', cijfer: 7.5, seq: 1 },
				{ competition: 'euro  cup', cijfer: 7.5, seq: 2 }
			])
		);
		// The tournament grouping treats both spellings as one tournament; so must the competition
		// the matches point at, or the tournament grade would sit on one of two competitions.
		expect(env.count('competition', "WHERE scope = 'international'")).toBe(1);
		expect(
			env.rows<Row>(
				"SELECT DISTINCT competition_id FROM match WHERE scope = 'international' AND competition_id IS NOT NULL"
			)
		).toHaveLength(1);
		expect(
			env.rows<Row>(
				`SELECT c.name FROM tournament_grade t JOIN competition c ON c.id = t.competition_id`
			)
		).toEqual([{ name: 'Euro Cup' }]);
		// A second import of the same file changes nothing, and finds the same competition again.
		const { runId, closed } = createExcelRun(env.ctx, {
			name: 'again.xlsx',
			bytes: international([
				{ competition: 'Euro Cup', cijfer: 7.5, seq: 1 },
				{ competition: 'euro  cup', cijfer: 7.5, seq: 2 }
			])
		});
		expect(closed).toBe(true);
		expect(getExcelRun(env.t.db, runId).run.status).toBe('applied');
		expect(env.count('competition', "WHERE scope = 'international'")).toBe(1);
	});

	it('lets a formula or an empty Cijfer neither count nor contradict', () => {
		env.importWorkbook(
			international([
				{ competition: 'Euro Cup', cijfer: 7.5 },
				{ competition: 'Euro Cup', cijfer: '=8/1' },
				{ competition: 'Euro Cup', cijfer: null },
				{ competition: 'Euro Cup', cijfer: 7.5 }
			])
		);
		expect(env.rows<Row>('SELECT score_10 FROM tournament_grade')).toEqual([{ score_10: 7.5 }]);
	});

	it('keeps a grade that is already there with another value, and says so', () => {
		env.importWorkbook(international([{ competition: 'Euro Cup', cijfer: 7.5, seq: 1 }]));
		const { runId } = createExcelRun(env.ctx, {
			name: 'again.xlsx',
			bytes: international([{ competition: 'Euro Cup', cijfer: 8, seq: 1 }])
		});
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(outcome.tournaments[0]).toMatchObject({ status: 'differs', score10: 8, existing: 7.5 });
		applyExcelRun(env.ctx, runId, NO_DECISIONS);
		expect(env.rows<Row>('SELECT score_10 FROM tournament_grade')).toEqual([{ score_10: 7.5 }]);
	});
});
