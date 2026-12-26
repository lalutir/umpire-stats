// One colleague, three spellings: RefAssist prints 'x. surname', the feedback PDFs and the Excel sheet
// a full name (or the sheet only a first name or surname). The three importers must still see one
// person and one match. Every name is fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMatch, setGrade, softDeleteMatch } from '../../src/lib/server/db/matches';
import { decisionsFrom } from '../../src/lib/server/import/decisions';
import { createPerson, findOrCreateSeason, NameIndex } from '../../src/lib/server/import/entities';
import { nameRefId } from '../../src/lib/server/import/execute';
import {
	getExcelRun,
	previewExcelRun,
	storedExcelRows,
	undoExcelRun,
	createExcelRun
} from '../../src/lib/server/import/excel/lifecycle';
import {
	applyRefassistRun,
	createRefassistRun
} from '../../src/lib/server/import/refassist/lifecycle';
import { applyRun, createUploadRun, previewRun } from '../../src/lib/server/import/runs';
import { NO_DECISIONS, type Decisions } from '../../src/lib/server/import/types';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import { smallWorkbook } from '../helpers/excel-fixture';
import { matchCardHtml, pageBytes } from '../helpers/refassist-page';
import { buildFormPdf } from '../helpers/refassist-pdf';

const OWNER = 'Test Umpire';
const PARTNER = 'Xander Voorbeeld';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

type Row = Record<string, unknown>;
const liveMatches = () => env.rows<Row>('SELECT * FROM match WHERE deleted_at IS NULL');
const partnerNames = () =>
	env
		.rows<Row>(
			`SELECT DISTINCT p.display_name AS name FROM match m JOIN person p ON p.id = m.partner_id
			 WHERE m.deleted_at IS NULL`
		)
		.map((row) => row.name);

function importRefassist(): void {
	const bytes = pageBytes(matchCardHtml());
	const { runId } = createRefassistRun(env.ctx, { name: 'aanwijzingen.htm', bytes });
	applyRefassistRun(env.ctx, runId, NO_DECISIONS);
}

async function uploadPdf(author = OWNER) {
	const bytes = buildFormPdf({
		kind: 'self',
		template: 'T2',
		author,
		home: 'Testclub H1',
		away: 'Proefclub H1',
		start: '13-09-2026 14:30',
		people: { umpire1: PARTNER, umpire2: OWNER, coach: null }
	});
	return createUploadRun(env.ctx, [{ name: 'self.pdf', bytes }]);
}

async function importPdf(decisions: Decisions = NO_DECISIONS): Promise<void> {
	const { runId } = await uploadPdf();
	applyRun(env.ctx, runId, decisions);
}

/** The sheet row of that match: the same self grade (3 on every item is 6.0) and cards. */
const sheet = (partner: string) =>
	smallWorkbook((s) => {
		s.season('2026/2027');
		s.match({ partner, self: 6, green: 2, yellow: 1, red: 0 });
	});

const excelRow = (runId: string) => storedExcelRows(getExcelRun(env.t.db, runId).rows)[0];

describe('a PDF after a RefAssist page', () => {
	it('takes the full name for the x. surname on file, shown and changeable on the preview', async () => {
		importRefassist();
		const { runId } = await uploadPdf();
		const preview = previewRun(env.t.db, runId, NO_DECISIONS, env.ctx.now().toISOString());
		const name = preview.outcome.names.find((entry) => entry.printed === PARTNER)!;
		expect(name).toMatchObject({ action: 'alias', displayName: 'x. Voorbeeld' });
		expect(name.choice).toBe(name.candidates[0].id);

		applyRun(env.ctx, runId, NO_DECISIONS);
		expect(liveMatches()).toHaveLength(1);
		expect(env.count('match_grade')).toBe(1);
		expect(env.rows('SELECT alias FROM person_alias')).toEqual([{ alias: PARTNER }]);
	});

	it('makes a new person when the owner says so', async () => {
		importRefassist();
		const { runId } = await uploadPdf();
		const preview = previewRun(env.t.db, runId, NO_DECISIONS, env.ctx.now().toISOString());
		const name = preview.outcome.names.find((entry) => entry.printed === PARTNER)!;

		applyRun(env.ctx, runId, decisionsFrom([[`name.${name.refId}`, 'new']]));
		expect(env.count('person_alias')).toBe(0);
		expect(env.count('person', `WHERE display_name = '${PARTNER}'`)).toBe(1);
	});
});

describe('a sheet after a RefAssist page and the PDFs', () => {
	for (const spelling of [PARTNER, 'Xander', 'Voorbeeld', 'x. Voorbeeld']) {
		it(`links a row that writes the colleague as '${spelling}'`, async () => {
			importRefassist();
			await importPdf();

			const people = env.count('person');

			const runId = env.importWorkbook(sheet(spelling));

			expect(excelRow(runId)).toMatchObject({ status: 'updated', target: 'linked' });
			expect(env.count('person')).toBe(people);
			expect(liveMatches()).toHaveLength(1);
			expect(liveMatches()[0]).toMatchObject({ cards_green: 2, cards_yellow: 1 });
			expect(partnerNames()).toEqual(['x. Voorbeeld']);
			// The same file again changes nothing, and the row is not held as shifted.
			expect(createExcelRun(env.ctx, { name: 'again.xlsx', bytes: sheet(spelling) }).closed).toBe(
				true
			);
		});
	}

	it('does not link a row of another colleague', async () => {
		importRefassist();
		await importPdf();
		const runId = env.importWorkbook(sheet('Yara Figurant'));
		expect(excelRow(runId)).toMatchObject({ status: 'created', target: 'new' });
		expect(liveMatches()).toHaveLength(2);
	});

	it('links after a sheet imported too early was undone, and leaves no second match', async () => {
		importRefassist();
		const early = env.importWorkbook(sheet(PARTNER));
		expect(excelRow(early)).toMatchObject({ target: 'new' });
		expect(liveMatches()).toHaveLength(2);
		undoExcelRun(env.ctx, early);
		await importPdf();

		const runId = env.importWorkbook(sheet(PARTNER));

		expect(excelRow(runId)).toMatchObject({ status: 'updated', target: 'linked' });
		expect(liveMatches()).toHaveLength(1);
		expect(liveMatches()[0]).toMatchObject({ source: 'refassist', cards_green: 2 });

		// And the next upload knows the link: the undone match stays hidden.
		const again = createExcelRun(env.ctx, { name: 'again.xlsx', bytes: sheet(PARTNER) });
		expect(again.closed).toBe(true);
		expect(excelRow(again.runId)).toMatchObject({ target: 'linked', reason: 'unchanged' });
		expect(liveMatches()).toHaveLength(1);
	});

	it('hides the people an undone sheet added, so the colleague stays one person', async () => {
		importRefassist();
		const live = () => env.count('person', 'WHERE deleted_at IS NULL');
		const before = live();
		// A second person under the full name, as the importer made before it knew both spellings.
		const asNew = decisionsFrom([[`name.${nameRefId('person', PARTNER)}`, 'new']]);
		const early = env.importWorkbook(sheet(PARTNER), asNew);
		expect(live()).toBe(before + 1);

		undoExcelRun(env.ctx, early);
		expect(live()).toBe(before);
		await importPdf();
		env.importWorkbook(sheet(PARTNER));

		expect(live()).toBe(before);
		expect(env.rows('SELECT alias FROM person_alias WHERE deleted_at IS NULL')).toEqual([
			{ alias: PARTNER }
		]);
		expect(liveMatches()).toHaveLength(1);
		expect(partnerNames()).toEqual(['x. Voorbeeld']);
	});

	it('keeps a person the undone sheet added when another match names them', () => {
		const early = env.importWorkbook(sheet(PARTNER));
		const { partner_id: partnerId, season_id: seasonId } = liveMatches()[0];
		createMatch(
			env.t.db,
			{
				seasonId: seasonId as string,
				scope: 'national',
				partnerId: partnerId as string,
				status: 'played',
				source: 'manual'
			},
			{ now: () => env.ctx.now().toISOString() }
		);

		undoExcelRun(env.ctx, early);

		expect(env.count('person', 'WHERE deleted_at IS NULL')).toBe(1);
	});

	it('does not warn about many changes when undone rows are redone against other matches', () => {
		const grades = [6, 6.5, 7, 7.5, 8];
		const book = smallWorkbook((s) => {
			s.season('2026/2027');
			for (const self of grades) s.match({ partner: PARTNER, self });
		});
		const early = env.importWorkbook(book);
		undoExcelRun(env.ctx, early);
		const options = { now: () => env.ctx.now().toISOString() };
		const now = options.now();
		const seasonId = findOrCreateSeason(env.t.db, '2026-2027', now);
		const partnerId = createPerson(env.t.db, 'x. Voorbeeld', now).id;
		for (const score10 of grades) {
			const values = { seasonId, scope: 'national', partnerId, status: 'played' } as const;
			const made = createMatch(env.t.db, { ...values, source: 'refassist' }, options);
			setGrade(env.t.db, made.id, { source: 'self', score10 }, options);
		}

		const { runId } = createExcelRun(env.ctx, { name: 'sheet.xlsx', bytes: book });
		const { outcome } = previewExcelRun(env.ctx, runId, NO_DECISIONS, options.now());

		expect(outcome.rows.filter((row) => row.target === 'linked')).toHaveLength(grades.length);
		expect(outcome.warnings).toEqual([]);
	});

	it('still brings back an undone row when there is nothing to link to', () => {
		const early = env.importWorkbook(sheet(PARTNER));
		undoExcelRun(env.ctx, early);
		const runId = env.importWorkbook(sheet(PARTNER));
		expect(excelRow(runId)).toMatchObject({ status: 'created', target: 'restored' });
		expect(env.count('match')).toBe(1);
	});

	it('does not move a row the owner deleted to another match', async () => {
		env.importWorkbook(sheet(PARTNER));
		softDeleteMatch(env.t.db, liveMatches()[0].id as string, {
			now: () => env.ctx.now().toISOString()
		});
		await importPdf();
		const { runId } = createExcelRun(env.ctx, { name: 'sheet.xlsx', bytes: sheet(PARTNER) });
		const preview = previewExcelRun(env.ctx, runId, NO_DECISIONS, env.ctx.now().toISOString());
		expect(preview.outcome.rows[0]).toMatchObject({ target: 'restored', links: [] });
	});
});

describe('spellings of a colleague', () => {
	const index = new NameIndex(
		[
			{ id: 'full', displayName: 'Xander Voorbeeld', keys: ['xander voorbeeld', 'x. voorbeeld'] },
			{ id: 'initials', displayName: 'y. de figurant', keys: ['y. de figurant'] },
			{ id: 'other', displayName: 'z. proef', keys: ['z. proef'] },
			{ id: 'twice', displayName: 'z.a. proef', keys: ['z.a. proef'] }
		],
		{ initials: true }
	);

	it('matches a first name, a surname or initials, and judges a full name on the full names', () => {
		expect(index.couldBe('Xander')).toEqual(['full']);
		expect(index.couldBe('Voorbeeld')).toEqual(['full']);
		expect(index.couldBe('de Figurant')).toEqual(['initials']);
		expect(index.couldBe('Xavier Voorbeeld')).toEqual([]);
		expect(index.couldBe('Yara')).toEqual([]);
	});

	it('picks an x. surname record only for a full name that fits exactly one', () => {
		expect(index.initialsTwin('Yara de Figurant')).toBe('initials');
		expect(index.initialsTwin('Zoe Proef')).toBeNull(); // two fit
		expect(index.initialsTwin('Xavier Voorbeeld')).toBeNull(); // known by another full name
		expect(index.initialsTwin('y. de figurant')).toBeNull(); // not a full name
		expect(new NameIndex(index.before).initialsTwin('Yara de Figurant')).toBeNull();
	});
});
