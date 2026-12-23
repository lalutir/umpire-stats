// The feedback PDF import end to end on a real migrated database: upload, preview, confirm,
// idempotency, people and alias decisions, linking to an Excel match, undo. Every PDF is built in
// code (tests/helpers/refassist-pdf.ts) and every name is fictional.

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMatch, setGrade, updateMatch } from '../../src/lib/server/db/matches';
import { findOrCreateSeason, createPerson, createTeam } from '../../src/lib/server/import/entities';
import { InvalidDecisionError, NO_DECISIONS } from '../../src/lib/server/import/types';
import {
	applyRun,
	createUploadRun,
	discardRun,
	getRun,
	previewRun,
	RunStateError,
	storedFiles,
	undoRun,
	UndoBlockedError,
	type RunContext
} from '../../src/lib/server/import/runs';
import { nameRefId, groupIdFor } from '../../src/lib/server/import/execute';
import { externalIdFor } from '../../src/lib/server/import/pdf/normalise';
import { amsterdamLocalToInstant, parseDutchDateTime } from '../../src/lib/time';
import { buildFormPdf, FORM_DEFAULTS, type FormOptions } from '../helpers/refassist-pdf';
import { createTestDb, type TestDb } from '../helpers/test-db';

const OWNER = 'Test Umpire';
const PARTNER = 'Test Partner';
const COACH = 'Test Coach';
const PEOPLE = { umpire1: PARTNER, umpire2: OWNER, coach: COACH };

function pdf(kind: FormOptions['kind'], options: Partial<FormOptions> = {}): Uint8Array {
	const author = { self: OWNER, partner: PARTNER, coach: COACH, team: OWNER }[kind];
	return buildFormPdf({ kind, template: 'T2', author, people: PEOPLE, ...options });
}

function files(...items: Array<[string, Uint8Array]>) {
	return items.map(([name, bytes]) => ({ name, bytes }));
}

let t: TestDb;
let dir: string;
let ctx: RunContext;

beforeEach(() => {
	t = createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'knhb-attachments-'));
	ctx = {
		db: t.db,
		now: () => new Date('2026-09-14T10:00:00.000Z'),
		userId: null,
		attachmentsDir: dir
	};
});

afterEach(() => {
	t.close();
	rmSync(dir, { recursive: true, force: true });
});

function count(table: string, where = ''): number {
	return (t.sqlite.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).get() as { n: number }).n;
}

function snapshot() {
	return {
		matches: count('match'),
		grades: count('match_grade'),
		attachments: count('attachment'),
		revisions: count('match_revision'),
		people: count('person'),
		teams: count('team'),
		aliases: count('person_alias')
	};
}

async function importAll(items: Array<[string, Uint8Array]>) {
	const { runId, closed } = await createUploadRun(ctx, files(...items));
	if (!closed) applyRun(ctx, runId, NO_DECISIONS);
	return runId;
}

describe('one self form, end to end', () => {
	it('previews without writing anything, then writes the match, grade, attachment and revision', async () => {
		const { runId, closed } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		expect(closed).toBe(false);
		expect(count('match')).toBe(0);
		expect(count('attachment')).toBe(0);
		expect(count('person')).toBe(0);
		expect(getRun(t.db, runId).run.status).toBe('previewed');

		const { outcome } = previewRun(t.db, runId, NO_DECISIONS);
		expect(outcome.files).toHaveLength(1);
		expect(outcome.files[0]).toMatchObject({ status: 'created', kind: 'self', source: 'self' });
		expect(outcome.groups[0]).toMatchObject({
			target: 'new',
			cardsUnknown: true,
			discipline: 'outdoor'
		});
		expect(count('match')).toBe(0); // the preview rolled back

		applyRun(ctx, runId, NO_DECISIONS);

		const match = t.sqlite.prepare('SELECT * FROM match').get() as Record<string, unknown>;
		expect(match).toMatchObject({
			scope: 'national',
			discipline: 'outdoor',
			kickoff_at: '2026-09-13T08:30:00.000Z',
			match_date: '2026-09-13',
			class_label: 'Jongens O14 - Topklasse',
			poule: 'A',
			hall_or_pitch: 'veld 2',
			home_score: 2,
			away_score: 1,
			status: 'played',
			source: 'refassist_pdf',
			cards_green: null,
			cards_yellow: null,
			cards_red: null
		});
		expect(String(match.external_id)).toMatch(/^pdf:[0-9a-f]{32}$/);
		expect(t.sqlite.prepare('SELECT label FROM season').get()).toEqual({ label: '2026-2027' });

		const grade = t.sqlite.prepare('SELECT * FROM match_grade').get() as Record<string, unknown>;
		expect(grade).toMatchObject({
			source: 'self',
			score_10: 6,
			form_version: 'v2_1to5',
			raw_total: 12,
			raw_max: 20,
			author_name: OWNER,
			submitted_at: '2026-09-14T07:05:00.000Z'
		});
		expect(JSON.parse(String(grade.item_scores_json))).toEqual({
			wedstrijdmanagement: 3,
			toepassing_spelregels: 3,
			persoonlijkheid: 3,
			samenwerken: 3
		});

		const attachment = t.sqlite.prepare('SELECT * FROM attachment').get() as Record<string, string>;
		expect(attachment).toMatchObject({ mime: 'application/pdf', source: 'refassist_pdf' });
		expect(grade.attachment_id).toBe(attachment.id);
		expect(existsSync(join(dir, attachment.stored_path))).toBe(true);
		expect(attachment.stored_path).toBe(
			`pdf/${attachment.sha256.slice(0, 2)}/${attachment.sha256.slice(2, 4)}/${attachment.sha256}.pdf`
		);

		const reasons = t.sqlite
			.prepare('SELECT reason FROM match_revision ORDER BY revision_no')
			.all();
		expect(reasons.every((row) => (row as { reason: string }).reason === 'import')).toBe(true);

		const run = getRun(t.db, runId);
		expect(run.run).toMatchObject({
			status: 'applied',
			rowsTotal: 1,
			rowsCreated: 1,
			rowsFailed: 0
		});
		expect(run.rows[0].status).toBe('created');
		// the raw row keeps what was read, including the text of the form
		expect(JSON.parse(run.rows[0].rawJson).parsed.items).toHaveLength(4);
		expect(count('audit_log', "WHERE action = 'import.applied'")).toBe(1);
	});

	it('derives indoor from a hall and leaves the discipline open for anything else', async () => {
		await importAll([
			['hall.pdf', pdf('self', { accommodation: 'Test Sporthal [Hal X2]' })],
			[
				'unknown.pdf',
				pdf('self', {
					accommodation: 'Test Sponsor Stadion [Centercourt]',
					start: '20-09-2026 12:00'
				})
			],
			['pitch.pdf', pdf('self', { accommodation: 'Test Park [veld 1]', start: '27-09-2026 12:00' })]
		]);
		const rows = t.sqlite
			.prepare('SELECT discipline, hall_or_pitch FROM match ORDER BY kickoff_at')
			.all();
		expect(rows).toEqual([
			{ discipline: 'indoor', hall_or_pitch: 'Hal X2' },
			{ discipline: null, hall_or_pitch: 'Centercourt' },
			{ discipline: 'outdoor', hall_or_pitch: 'veld 1' }
		]);
	});

	it('never writes a card count: unknown stays NULL, not 0', async () => {
		await importAll([['self.pdf', pdf('self')]]);
		const row = t.sqlite.prepare('SELECT cards_green, cards_yellow, cards_red FROM match').get();
		expect(row).toEqual({ cards_green: null, cards_yellow: null, cards_red: null });
	});
});

describe('the five forms of one match', () => {
	const all = (): Array<[string, Uint8Array]> => [
		['self.pdf', pdf('self')],
		['partner.pdf', pdf('partner', { scores: [4, 4, 4, 4] })],
		['coach.pdf', pdf('coach', { scores: [5, 4, 4, 4, 4] })],
		['home.pdf', pdf('team', { side: 'home', scores: [3, 4, 2] })],
		['away.pdf', pdf('team', { side: 'away', scores: [5, 5, 5] })]
	];

	it('become one match with one grade per source, and the people and teams are created', async () => {
		const runId = await importAll(all());
		expect(count('match')).toBe(1);
		const grades = t.sqlite
			.prepare('SELECT source, score_10, author_name FROM match_grade ORDER BY source')
			.all();
		expect(grades).toEqual([
			{ source: 'away_team', score_10: 10, author_name: null },
			{ source: 'coach', score_10: 8.4, author_name: COACH },
			{ source: 'home_team', score_10: 6, author_name: null },
			{ source: 'partner', score_10: 8, author_name: PARTNER },
			{ source: 'self', score_10: 6, author_name: OWNER }
		]);
		expect(count('attachment')).toBe(5);
		const match = t.sqlite.prepare('SELECT partner_id FROM match').get() as { partner_id: string };
		expect(
			t.sqlite.prepare('SELECT display_name FROM person WHERE id = ?').get(match.partner_id)
		).toEqual({
			display_name: PARTNER
		});
		// the owner and the coach are people too; the owner is not the partner
		expect(t.sqlite.prepare('SELECT display_name FROM person ORDER BY display_name').all()).toEqual(
			[{ display_name: PARTNER }, { display_name: COACH }].sort((a, b) =>
				a.display_name.localeCompare(b.display_name)
			)
		);
		expect(
			t.sqlite.prepare('SELECT name, club_name, team_code FROM team ORDER BY name').all()
		).toEqual([
			{ name: 'Test HC Alpha JO14-1', club_name: 'Test HC Alpha', team_code: 'JO14-1' },
			{ name: 'Test HC Beta JO14-2', club_name: 'Test HC Beta', team_code: 'JO14-2' }
		]);
		const { rows } = getRun(t.db, runId);
		expect(storedFiles(rows).map((file) => [file.fileName, file.status, file.source])).toEqual([
			['self.pdf', 'created', 'self'],
			['partner.pdf', 'created', 'partner'],
			['coach.pdf', 'created', 'coach'],
			['home.pdf', 'created', 'home_team'],
			['away.pdf', 'created', 'away_team']
		]);
	});

	it('are found again by start time and teams: a later form joins the match', async () => {
		await importAll([['self.pdf', pdf('self')]]);
		const before = snapshot();
		const runId = await importAll([['partner.pdf', pdf('partner', { scores: [4, 4, 4, 4] })]]);
		expect(count('match')).toBe(1);
		expect(count('match_grade')).toBe(before.grades + 1);
		const { rows } = getRun(t.db, runId);
		expect(rows[0].status).toBe('created');
		// the partner was not known yet: created now, and the match gets it
		expect(
			(t.sqlite.prepare('SELECT partner_id FROM match').get() as { partner_id: string | null })
				.partner_id
		).not.toBeNull();
	});

	it('one upload with the same source twice keeps the first', async () => {
		const runId = await importAll([
			['self-a.pdf', pdf('self', { scores: [3, 3, 3, 3] })],
			['self-b.pdf', pdf('self', { scores: [5, 5, 5, 5] })]
		]);
		expect(count('match_grade')).toBe(1);
		const { rows } = getRun(t.db, runId);
		expect(storedFiles(rows).map((file) => [file.status, file.reason])).toEqual([
			['created', null],
			['skipped', 'same_source_in_upload']
		]);
	});
});

describe('re-uploading changes nothing', () => {
	it('the same PDF again writes no match, grade, attachment, person, alias or revision', async () => {
		const bytes = pdf('self');
		await importAll([['self.pdf', bytes]]);
		const before = snapshot();

		const { runId, closed } = await createUploadRun(ctx, files(['again.pdf', bytes]));
		expect(closed).toBe(true);
		expect(snapshot()).toEqual(before);
		const run = getRun(t.db, runId);
		expect(run.run).toMatchObject({ status: 'applied', rowsCreated: 0, rowsSkipped: 1 });
		expect(storedFiles(run.rows)[0]).toMatchObject({
			status: 'duplicate',
			reason: 'already_imported'
		});
		// ...but the upload itself is on record
		expect(count('import_run')).toBe(2);
		expect(count('import_row')).toBe(2);
	});

	it('the same PDF twice in one upload is imported once', async () => {
		const bytes = pdf('self');
		const runId = await importAll([
			['a.pdf', bytes],
			['b.pdf', bytes]
		]);
		expect(count('match_grade')).toBe(1);
		expect(count('attachment')).toBe(1);
		expect(storedFiles(getRun(t.db, runId).rows).map((file) => [file.status, file.reason])).toEqual(
			[
				['created', null],
				['duplicate', 'same_file_in_upload']
			]
		);
	});

	it('a re-exported form with the same content (other bytes) adds nothing', async () => {
		await importAll([['self.pdf', pdf('self')]]);
		const before = snapshot();
		const other = pdf('self', { submitted: null }); // different bytes, same scores
		const runId = await importAll([['self-2.pdf', other]]);
		expect(snapshot().grades).toBe(before.grades);
		expect(snapshot().matches).toBe(before.matches);
		const file = storedFiles(getRun(t.db, runId).rows)[0];
		expect(file.status).toBe('skipped');
	});
});

describe('unreadable and unknown PDFs', () => {
	it('are reported per file and never half-imported, while the good file in the upload is imported', async () => {
		const { runId } = await createUploadRun(
			ctx,
			files(
				['good.pdf', pdf('self')],
				['notes.txt', new TextEncoder().encode('just some text')],
				['broken.pdf', new TextEncoder().encode('%PDF-1.4\nthis is not a pdf')],
				['unknown.pdf', pdf('self', { titleLine2: 'door iemand anders' })],
				[
					'unanswered.pdf',
					pdf('self', { unanswered: 'persoonlijkheid', start: '20-09-2026 12:00' })
				]
			)
		);
		applyRun(ctx, runId, NO_DECISIONS);
		const { rows, run } = getRun(t.db, runId);
		const status = storedFiles(rows).map((file) => [file.fileName, file.status, file.reason]);
		expect(status).toEqual([
			['good.pdf', 'created', null],
			['notes.txt', 'failed', 'not_a_pdf'],
			['broken.pdf', 'failed', 'unreadable'],
			['unknown.pdf', 'failed', 'unknown_form'],
			['unanswered.pdf', 'failed', 'option_missing']
		]);
		expect(run).toMatchObject({ rowsTotal: 5, rowsCreated: 1, rowsFailed: 4 });
		expect(count('match')).toBe(1);
		expect(count('match_grade')).toBe(1);
		expect(count('attachment')).toBe(1);
		// failed rows keep what was known: the hash and a reason
		const failed = rows.filter((row) => row.status === 'failed');
		expect(failed.every((row) => row.error && row.sourceKey?.length === 64)).toBe(true);
	});

	it('an upload with only failures is closed at once', async () => {
		const { runId, closed } = await createUploadRun(
			ctx,
			files(['notes.txt', new TextEncoder().encode('nope')])
		);
		expect(closed).toBe(true);
		expect(getRun(t.db, runId).run).toMatchObject({ status: 'applied', rowsFailed: 1 });
		expect(snapshot()).toMatchObject({ matches: 0, grades: 0, attachments: 0 });
	});

	it('a write that fails rolls back its whole match and reports its files, other matches go on', async () => {
		t.sqlite.exec(`CREATE TRIGGER test_fail_coach BEFORE INSERT ON match_grade
			WHEN NEW.source = 'coach' BEGIN SELECT RAISE(ABORT, 'test failure'); END;`);
		const { runId } = await createUploadRun(
			ctx,
			files(
				['a-self.pdf', pdf('self')],
				['a-coach.pdf', pdf('coach')],
				['b-self.pdf', pdf('self', { start: '20-09-2026 12:00' })]
			)
		);
		const quiet = console.error;
		console.error = () => {};
		try {
			applyRun(ctx, runId, NO_DECISIONS);
		} finally {
			console.error = quiet;
		}
		const files_ = storedFiles(getRun(t.db, runId).rows);
		expect(files_.map((file) => [file.fileName, file.status, file.reason])).toEqual([
			['a-self.pdf', 'failed', 'write_failed'],
			['a-coach.pdf', 'failed', 'write_failed'],
			['b-self.pdf', 'created', null]
		]);
		// nothing of the failed match is left: no match, no grade, no attachment, no person
		expect(count('match')).toBe(1);
		expect(count('match_grade')).toBe(1);
		expect(count('attachment')).toBe(1);
		expect(t.sqlite.prepare('SELECT kickoff_at FROM match').get()).toEqual({
			kickoff_at: '2026-09-20T10:00:00.000Z'
		});
	});
});

describe('people and the alias review', () => {
	it('offers a person that looks like the printed name; the default is a new person', async () => {
		createPerson(t.db, 'Test Partnr', '2026-09-01T00:00:00.000Z'); // a typo of the partner
		const { runId } = await createUploadRun(ctx, files(['partner.pdf', pdf('partner')]));
		const { outcome } = previewRun(t.db, runId, NO_DECISIONS);
		const partner = outcome.names.find((name) => name.printed === PARTNER)!;
		expect(partner).toMatchObject({ kind: 'person', action: 'created', choice: 'new' });
		expect(partner.candidates.map((candidate) => candidate.displayName)).toEqual(['Test Partnr']);
		expect(partner.refId).toBe(nameRefId('person', PARTNER));

		applyRun(ctx, runId, NO_DECISIONS);
		expect(count('person')).toBe(3); // typo, partner, coach... the default is "new"
	});

	it('choosing a candidate remembers the spelling as an alias and reuses the person', async () => {
		const existing = createPerson(t.db, 'Test Partnr', '2026-09-01T00:00:00.000Z');
		const { runId } = await createUploadRun(ctx, files(['partner.pdf', pdf('partner')]));
		const decisions = {
			names: { [nameRefId('person', PARTNER)]: existing.id },
			links: {},
			grades: {}
		};
		applyRun(ctx, runId, decisions);

		const alias = t.sqlite
			.prepare('SELECT person_id, alias, normalized_alias FROM person_alias')
			.get();
		expect(alias).toEqual({
			person_id: existing.id,
			alias: PARTNER,
			normalized_alias: 'test partner'
		});
		const match = t.sqlite.prepare('SELECT partner_id FROM match').get() as { partner_id: string };
		expect(match.partner_id).toBe(existing.id);
		expect(
			(t.sqlite.prepare('SELECT author_name FROM match_grade').get() as { author_name: string })
				.author_name
		).toBe('Test Partnr'); // the author is spelled as the person is known

		// next time the printed spelling resolves without asking
		const second = await createUploadRun(
			ctx,
			files(['partner2.pdf', pdf('partner', { start: '20-09-2026 12:00' })])
		);
		const { outcome } = previewRun(t.db, second.runId, NO_DECISIONS);
		expect(outcome.names.find((name) => name.printed === PARTNER)).toMatchObject({
			action: 'existing',
			entityId: existing.id,
			candidates: []
		});
	});

	it('rejects a decision that names someone who is not a candidate, and writes nothing', async () => {
		const stranger = createPerson(t.db, 'Test Anders Iemand', '2026-09-01T00:00:00.000Z');
		const { runId } = await createUploadRun(ctx, files(['partner.pdf', pdf('partner')]));
		const decisions = {
			names: { [nameRefId('person', PARTNER)]: stranger.id },
			links: {},
			grades: {}
		};
		expect(() => applyRun(ctx, runId, decisions)).toThrow(InvalidDecisionError);
		expect(count('match')).toBe(0);
		expect(count('person_alias')).toBe(0);
		expect(getRun(t.db, runId).run.status).toBe('previewed');
	});

	it('the partner is the other umpire of the match, whoever fills in the form', async () => {
		await importAll([['self.pdf', pdf('self')]]);
		const partner = t.sqlite
			.prepare('SELECT display_name FROM person p JOIN match m ON m.partner_id = p.id')
			.get();
		expect(partner).toEqual({ display_name: PARTNER });
	});
});

const groupId = () =>
	groupIdFor(
		externalIdFor(
			amsterdamLocalToInstant(parseDutchDateTime(FORM_DEFAULTS.start)!),
			FORM_DEFAULTS.home,
			FORM_DEFAULTS.away
		)
	);

describe('linking to a match from the Excel sheet', () => {
	function excelMatch(options: { partner?: string; self?: number; partnerGrade?: number } = {}) {
		const seasonId = findOrCreateSeason(t.db, '2026-2027', '2026-09-01T00:00:00.000Z');
		const partner = createPerson(t.db, options.partner ?? PARTNER, '2026-09-01T00:00:00.000Z');
		const created = createMatch(
			t.db,
			{
				seasonId,
				scope: 'national',
				seqInSeason: 1,
				partnerId: partner.id,
				cardsGreen: 0,
				cardsYellow: 1,
				cardsRed: 0,
				status: 'played',
				source: 'excel',
				externalId: 'excel:test:1'
			},
			{ now: () => '2026-09-01T00:00:00.000Z' }
		);
		if (options.self !== undefined) {
			setGrade(
				t.db,
				created.id,
				{ source: 'self', score10: options.self },
				{ now: () => '2026-09-01T00:00:00.000Z' }
			);
		}
		if (options.partnerGrade !== undefined) {
			setGrade(
				t.db,
				created.id,
				{ source: 'partner', score10: options.partnerGrade },
				{ now: () => '2026-09-01T00:00:00.000Z' }
			);
		}
		return created.id;
	}

	it('offers the match with the same partner and the same grade, and creates a new match unless told', async () => {
		const excel = excelMatch({ self: 6 });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		const { outcome } = previewRun(t.db, runId, NO_DECISIONS);
		const group = outcome.groups[0];
		expect(group.target).toBe('new');
		expect(group.candidates).toHaveLength(1);
		expect(group.candidates[0]).toMatchObject({
			matchId: excel,
			partnerMatches: true,
			cards: { green: 0, yellow: 1, red: 0 },
			grades: [{ source: 'self', existing: 6, incoming: 6, equal: true }]
		});
		expect(group.chosenLink).toBeNull();

		applyRun(ctx, runId, NO_DECISIONS);
		expect(count('match')).toBe(2); // no silent link
		expect(
			(
				t.sqlite.prepare('SELECT kickoff_at FROM match WHERE id = ?').get(excel) as {
					kickoff_at: string | null;
				}
			).kickoff_at
		).toBeNull();
	});

	it('links on confirmation: the Excel match gets date, teams and the attachment, its cards stay', async () => {
		const excel = excelMatch({ self: 6 });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		applyRun(ctx, runId, { names: {}, links: { [groupId()]: excel }, grades: {} });

		expect(count('match')).toBe(1);
		const row = t.sqlite.prepare('SELECT * FROM match WHERE id = ?').get(excel) as Record<
			string,
			unknown
		>;
		expect(row).toMatchObject({
			kickoff_at: '2026-09-13T08:30:00.000Z',
			match_date: '2026-09-13',
			discipline: 'outdoor',
			class_label: 'Jongens O14 - Topklasse',
			cards_green: 0,
			cards_yellow: 1,
			cards_red: 0,
			source: 'excel'
		});
		expect(row.home_team_id).not.toBeNull();
		const grade = t.sqlite
			.prepare('SELECT attachment_id, item_scores_json, author_name FROM match_grade')
			.get() as Record<string, string | null>;
		expect(grade.attachment_id).not.toBeNull();
		expect(grade.item_scores_json).not.toBeNull();
		expect(count('match_grade')).toBe(1); // the grade was enriched, not duplicated
	});

	it('shows a difference when the grades disagree; keep is the default, replace is a choice', async () => {
		const excel = excelMatch({ self: 7 });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		const link = { [groupId()]: excel };

		const kept = previewRun(t.db, runId, { names: {}, links: link, grades: {} }).outcome;
		expect(kept.groups[0].conflicts).toEqual([
			{ source: 'self', existing: 7, incoming: 6, decision: 'keep' }
		]);
		expect(kept.files[0]).toMatchObject({ status: 'skipped', reason: 'grade_differs_kept' });

		const replaced = previewRun(t.db, runId, {
			names: {},
			links: link,
			grades: { [`${groupId()}:self`]: 'replace' }
		}).outcome;
		expect(replaced.files[0].status).toBe('updated');

		applyRun(ctx, runId, { names: {}, links: link, grades: { [`${groupId()}:self`]: 'replace' } });
		expect(t.sqlite.prepare('SELECT score_10 FROM match_grade').get()).toEqual({ score_10: 6 });
	});

	it('does not offer a match with another partner and no equal grade', async () => {
		excelMatch({ partner: 'Test Someone Else', self: 9 });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		const { outcome } = previewRun(t.db, runId, NO_DECISIONS);
		expect(outcome.groups[0].candidates).toEqual([]);
	});

	it('does not offer a match dated on another day: linking would move it', async () => {
		const excel = excelMatch({ self: 6 });
		updateMatch(t.db, excel, { matchDate: '2026-09-12' });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		expect(previewRun(t.db, runId, NO_DECISIONS).outcome.groups[0].candidates).toEqual([]);

		updateMatch(t.db, excel, { matchDate: '2026-09-13' });
		expect(previewRun(t.db, runId, NO_DECISIONS).outcome.groups[0].candidates).toHaveLength(1);
	});

	it('refuses a link to a match that was not offered', async () => {
		const other = excelMatch({ partner: 'Test Someone Else', self: 9 });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		expect(() =>
			applyRun(ctx, runId, { names: {}, links: { [groupId()]: other }, grades: {} })
		).toThrow(InvalidDecisionError);
		expect(count('attachment')).toBe(0);
	});

	it('undo gives the Excel match back as it was', async () => {
		const excel = excelMatch({ self: 7 });
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		applyRun(ctx, runId, {
			names: {},
			links: { [groupId()]: excel },
			grades: { [`${groupId()}:self`]: 'replace' }
		});
		undoRun(ctx, runId);
		const row = t.sqlite.prepare('SELECT * FROM match WHERE id = ?').get(excel) as Record<
			string,
			unknown
		>;
		expect(row).toMatchObject({
			kickoff_at: null,
			match_date: null,
			deleted_at: null,
			cards_yellow: 1
		});
		expect(
			t.sqlite
				.prepare(
					'SELECT score_10, attachment_id, item_scores_json, deleted_at FROM match_grade WHERE deleted_at IS NULL'
				)
				.get()
		).toEqual({
			score_10: 7,
			attachment_id: null,
			item_scores_json: null,
			deleted_at: null
		});
	});
});

describe('linking to a match entered by hand', () => {
	const AT = '2026-09-13T12:00:00.000Z';

	function manualMatch(options: { home?: string; away?: string; partner?: string } = {}) {
		return createMatch(
			t.db,
			{
				seasonId: findOrCreateSeason(t.db, '2026-2027', AT),
				scope: 'national',
				matchDate: '2026-09-13',
				homeTeamId: createTeam(t.db, options.home ?? FORM_DEFAULTS.home, AT).id,
				awayTeamId: createTeam(t.db, options.away ?? FORM_DEFAULTS.away, AT).id,
				partnerId: options.partner ? createPerson(t.db, options.partner, AT).id : null,
				status: 'played',
				source: 'manual'
			},
			{ now: () => AT }
		).id;
	}

	async function upload(kind: 'self' | 'partner') {
		const { runId } = await createUploadRun(ctx, files([`${kind}.pdf`, pdf(kind)]));
		return { runId, group: previewRun(t.db, runId, NO_DECISIONS).outcome.groups[0] };
	}

	function link(runId: string, matchId: string) {
		applyRun(ctx, runId, { names: {}, links: { [groupId()]: matchId }, grades: {} });
	}

	it('offers a match without partner or grades when date and teams agree', async () => {
		const manual = manualMatch();
		const { runId, group } = await upload('self');
		expect(group.candidates.map((candidate) => candidate.matchId)).toEqual([manual]);
		expect(group.chosenLink).toBeNull();

		link(runId, manual);
		expect(count('match')).toBe(1);
		expect(count('match_grade')).toBe(1);
	});

	it.each(['scheduled', 'cancelled'] as const)(
		'marks a linked %s match as played, and undo puts the status back',
		async (status) => {
			const manual = manualMatch();
			updateMatch(t.db, manual, { status });
			const statusOf = () =>
				t.sqlite.prepare('SELECT status FROM match WHERE id = ?').pluck().get(manual);

			const { runId } = await upload('self');
			link(runId, manual);
			expect(statusOf()).toBe('played');

			undoRun(ctx, runId);
			expect(statusOf()).toBe(status);
		}
	);

	it('does not offer a match with other teams and no partner or grade in common', async () => {
		manualMatch({ home: 'Test HC Gamma JO14-1' });
		expect((await upload('self')).group.candidates).toEqual([]);
	});

	it('offers a linked match with its own team spelling to a later form of the same start', async () => {
		const manual = manualMatch({ home: 'Alpha 1', away: 'Beta 2' });
		createPerson(t.db, PARTNER, AT);
		t.sqlite
			.prepare('UPDATE match SET partner_id = (SELECT id FROM person) WHERE id = ?')
			.run(manual);

		const first = await upload('self');
		link(first.runId, manual);

		const second = await upload('partner');
		expect(second.group.candidates.map((candidate) => candidate.matchId)).toEqual([manual]);
		link(second.runId, manual);

		expect(count('match')).toBe(1);
		expect(count('match_grade')).toBe(2);
	});

	it('offers a linked match without partner to a later form by its start alone', async () => {
		const manual = manualMatch({ home: 'Alpha 1', away: 'Beta 2' });
		updateMatch(t.db, manual, { kickoffAt: '2026-09-13T08:30:00.000Z' });
		const { group } = await upload('self');
		expect(group.candidates.map((candidate) => candidate.matchId)).toEqual([manual]);
	});
});

describe('confirm, discard and undo', () => {
	it('confirming twice is refused', async () => {
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		applyRun(ctx, runId, NO_DECISIONS);
		const before = snapshot();
		expect(() => applyRun(ctx, runId, NO_DECISIONS)).toThrow(RunStateError);
		expect(snapshot()).toEqual(before);
	});

	it('discarding writes nothing and keeps the raw rows', async () => {
		const { runId } = await createUploadRun(ctx, files(['self.pdf', pdf('self')]));
		discardRun(ctx, runId);
		expect(snapshot()).toMatchObject({ matches: 0, grades: 0, attachments: 0, people: 0 });
		const { run, rows } = getRun(t.db, runId);
		expect(run.status).toBe('discarded');
		expect(rows).toHaveLength(1);
		expect(rows[0].status).toBe('skipped');
		expect(JSON.parse(rows[0].rawJson).parsed.kind).toBe('self');
		expect(() => applyRun(ctx, runId, NO_DECISIONS)).toThrow(RunStateError);
		expect(count('audit_log', "WHERE action = 'import.discarded'")).toBe(1);
	});

	it('undo hides what the run created and nothing is deleted', async () => {
		const runId = await importAll([
			['self.pdf', pdf('self')],
			['partner.pdf', pdf('partner')]
		]);
		undoRun(ctx, runId);

		expect(count('match', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(count('match_grade', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(count('attachment', 'WHERE deleted_at IS NULL')).toBe(0);
		// ...but every row is still there
		expect(count('match')).toBe(1);
		expect(count('match_grade')).toBe(2);
		expect(count('attachment')).toBe(2);
		expect(getRun(t.db, runId).run.status).toBe('undone');
		expect(getRun(t.db, runId).rows.map((row) => row.status)).toEqual(['undone', 'undone']);
		// teams and people stay: other data may point at them
		expect(count('team')).toBe(2);
		expect(count('audit_log', "WHERE action = 'import.undone'")).toBe(1);
		expect(() => undoRun(ctx, runId)).toThrow(RunStateError);
	});

	it('the same files can be imported again after an undo: the match comes back, no duplicates', async () => {
		const items: Array<[string, Uint8Array]> = [
			['self.pdf', pdf('self')],
			['partner.pdf', pdf('partner')]
		];
		const first = await importAll(items);
		undoRun(ctx, first);
		const second = await importAll(items);

		expect(count('match')).toBe(1);
		expect(count('match', 'WHERE deleted_at IS NULL')).toBe(1);
		expect(count('match_grade', 'WHERE deleted_at IS NULL')).toBe(2);
		expect(count('attachment', 'WHERE deleted_at IS NULL')).toBe(2);
		expect(storedFiles(getRun(t.db, second).rows).map((file) => file.status)).toEqual([
			'created',
			'created'
		]);
		const reasons = t.sqlite
			.prepare('SELECT reason FROM match_revision ORDER BY revision_no')
			.all()
			.map((row) => (row as { reason: string }).reason);
		// the undo is a delete, the second import brings the match back as an import
		expect(reasons).toContain('delete');
		expect(reasons[reasons.length - 1]).toBe('import');
	});

	it('undo refuses when the match was changed since, and changes nothing', async () => {
		const runId = await importAll([['self.pdf', pdf('self')]]);
		const id = (t.sqlite.prepare('SELECT id FROM match').get() as { id: string }).id;
		updateMatch(t.db, id, { cardsYellow: 1, cardsGreen: 0, cardsRed: 0 });
		const before = snapshot();
		expect(() => undoRun(ctx, runId)).toThrow(UndoBlockedError);
		expect(snapshot()).toEqual(before);
		expect(count('match', 'WHERE deleted_at IS NULL')).toBe(1);
		expect(getRun(t.db, runId).run.status).toBe('applied');
	});

	it('undo withdraws an alias the run learned', async () => {
		const existing = createPerson(t.db, 'Test Partnr', '2026-09-01T00:00:00.000Z');
		const { runId } = await createUploadRun(ctx, files(['partner.pdf', pdf('partner')]));
		applyRun(ctx, runId, {
			names: { [nameRefId('person', PARTNER)]: existing.id },
			links: {},
			grades: {}
		});
		expect(count('person_alias', 'WHERE deleted_at IS NULL')).toBe(1);
		undoRun(ctx, runId);
		expect(count('person_alias', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(count('person_alias')).toBe(1);
	});
});

describe('import_run and import_row are never deleted', () => {
	it('keeps every upload, with what was read from it', async () => {
		await importAll([['self.pdf', pdf('self')]]);
		await createUploadRun(ctx, files(['junk.pdf', new TextEncoder().encode('x')]));
		expect(count('import_run')).toBe(2);
		expect(count('import_row')).toBe(2);
		expect(() => t.sqlite.exec('DELETE FROM import_row')).toThrow();
		expect(() => t.sqlite.exec('DELETE FROM import_run')).toThrow();
	});
});
