// The RefAssist saved-page import on a real migrated database: preview, confirm, matching against
// existing matches, re-uploads, cancellation and undo. Every page is built in code and every name
// is fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createMatch,
	setGrade,
	softDeleteMatch,
	updateMatch
} from '../../src/lib/server/db/matches';
import { decisionsFrom } from '../../src/lib/server/import/decisions';
import {
	createPerson,
	createTeam,
	createTeamAlias,
	findOrCreateCompetition,
	findOrCreateSeason
} from '../../src/lib/server/import/entities';
import { cardRef } from '../../src/lib/server/import/refassist/execute';
import {
	discardRefassistRun,
	getRefassistRun,
	undoRefassistRun
} from '../../src/lib/server/import/refassist/lifecycle';
import { applyRun, createUploadRun, UndoBlockedError } from '../../src/lib/server/import/runs';
import { NO_DECISIONS, type Decisions } from '../../src/lib/server/import/types';
import { createRefassistEnv } from '../helpers/refassist-env';
import { buildFormPdf } from '../helpers/refassist-pdf';
import { matchCardHtml, SECRET, tournamentCardHtml } from '../helpers/refassist-page';

const NOW = '2026-09-14T09:00:00.000Z';
const PAST = matchCardHtml();
const FUTURE = matchCardHtml({ id: '1002', date: 'zo 4 okt 2026', home: 'Voorbeeld D1' });

let env: ReturnType<typeof createRefassistEnv>;
beforeEach(() => {
	env = createRefassistEnv();
});
afterEach(() => env.t.close());

type Row = Record<string, unknown>;
const matches = () => env.rows<Row>('SELECT * FROM match ORDER BY match_date, seq_in_season');
const decide = (fields: Record<string, string>): Decisions => decisionsFrom(Object.entries(fields));
const options = { now: () => NOW };

/** A match that was not made by this import, on the date and teams of the PAST card. */
function seed(values: Record<string, unknown> = {}) {
	const { db } = env.t;
	const team = (name: string) =>
		(
			env.rows<{ id: string }>('SELECT id FROM team WHERE name = ?', name)[0] ??
			createTeam(db, name, NOW)
		).id;
	return createMatch(
		db,
		{
			seasonId: findOrCreateSeason(db, '2026-2027', NOW),
			scope: 'national',
			matchDate: '2026-09-13',
			homeTeamId: team('Testclub H1'),
			awayTeamId: team('Proefclub H1'),
			status: 'played',
			source: 'manual',
			...values
		},
		options
	);
}

describe('a first import', () => {
	it('previews without writing, then writes matches with a revision each', () => {
		const { runId, closed } = env.upload(PAST, FUTURE);
		expect(closed).toBe(false);
		const preview = env.preview(runId);
		expect(preview.totals).toMatchObject({ cards: 2, created: 2, updated: 0, failed: 0 });
		expect(preview.competitions).toMatchObject([{ name: 'Heren - 2e klasse', scope: 'national' }]);
		expect(env.count('match')).toBe(0);
		expect(env.count('team')).toBe(0);

		env.apply(runId);

		expect(matches()).toMatchObject([
			{
				external_id: '1001',
				source: 'refassist',
				scope: 'national',
				status: 'played',
				match_date: '2026-09-13',
				kickoff_at: '2026-09-13T12:30:00.000Z',
				discipline: 'outdoor',
				role: 'umpire',
				class_label: 'Heren - 2e klasse',
				round: null,
				cards_green: null,
				cards_yellow: null,
				cards_red: null
			},
			{ external_id: '1002', status: 'scheduled' }
		]);
		expect(env.rows('SELECT display_name FROM person')).toEqual([{ display_name: 'x. Voorbeeld' }]);
		expect(env.rows('SELECT name, city FROM venue')).toEqual([
			{ name: 'Sportpark Voorbeeld', city: 'Teststad' }
		]);
		expect(env.rows('SELECT DISTINCT reason FROM match_revision')).toEqual([{ reason: 'import' }]);
		expect(env.count('match_revision')).toBe(2);
	});

	it('keeps the token and account ids out of every table and stores no file', () => {
		env.importPage([PAST]);
		const tables = env.rows<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'");
		for (const { name } of tables) {
			expect(JSON.stringify(env.rows(`SELECT * FROM "${name}"`)), name).not.toContain(SECRET);
		}
		expect(env.count('attachment')).toBe(0);
		expect(env.count('import_row')).toBe(1);
	});

	it('keeps tournament, reserve and failed cards raw, and imports them only when asked', () => {
		const tournament = tournamentCardHtml({
			title: 'NK O14 Poulefase',
			range: 'za 12 - zo 13 sep 2026'
		});
		const reserve = matchCardHtml({
			id: '1003',
			date: 'za 12 sep 2026',
			role: 'Reserve scheidsrechter · Veld'
		});
		const broken = matchCardHtml({ id: '1004', date: 'binnenkort' });
		const cup = matchCardHtml({ poules: 'Meisjes O14 - Poulefase - A' });

		const { runId } = env.upload(tournament, cup, reserve, broken);
		const preview = env.preview(runId);
		expect(preview.totals).toMatchObject({ created: 1, skipped: 1, failed: 1, tournaments: 1 });
		expect(preview.splits[0]).toMatchObject({
			competition: 'NK Meisjes O14',
			round: 'Poulefase'
		});
		expect(preview.rows.find((row) => row.reason === 'reserve')?.includable).toBe(true);
		env.apply(runId);
		expect(matches()).toHaveLength(1);
		expect(env.count('import_row')).toBe(4);

		env.importPage([reserve], decide({ [`row.${cardRef('1003')}`]: 'apply' }));
		expect(env.rows("SELECT role FROM match WHERE external_id = '1003'")).toEqual([
			{ role: 'reserve' }
		]);
	});

	it('takes the chosen scope and the corrected split, and reuses the competition', () => {
		const { runId } = env.upload(PAST);
		const [competition] = env.preview(runId).competitions;
		const [split] = env.preview(runId).splits;
		const corrected = decide({ [`comp.${split.ref}`]: 'Heren 2', [`round.${split.ref}`]: 'R1' });
		const renamed = env.preview(runId, corrected).competitions[0];
		env.apply(runId, {
			...corrected,
			scope: { [renamed.ref]: 'district', [competition.ref]: 'other' }
		});
		expect(env.rows('SELECT name, scope FROM competition')).toEqual([
			{ name: 'Heren 2', scope: 'district' }
		]);
		expect(matches()[0]).toMatchObject({ round: 'R1' });

		env.importPage([matchCardHtml({ id: '1005', date: 'zo 6 sep 2026' })]);
		expect(env.count('competition')).toBe(2); // the printed name, without the correction
	});

	it('offers initials as the same person and adds the alias only on choice', () => {
		const person = createPerson(env.t.db, 'Xander Voorbeeld', NOW);
		const { runId } = env.upload(PAST);
		const name = env.preview(runId).names.find((entry) => entry.kind === 'person')!;
		expect(name.candidates.map((candidate) => candidate.id)).toContain(person.id);
		expect(name.action).toBe('created');
		env.apply(runId, decide({ [`name.${name.refId}`]: person.id }));
		expect(env.count('person')).toBe(1);
		expect(env.rows('SELECT alias FROM person_alias')).toEqual([{ alias: 'x. Voorbeeld' }]);
		expect(matches()[0]).toMatchObject({ partner_id: person.id });
	});

	it('writes nothing for a discarded preview', () => {
		const { runId } = env.upload(PAST);
		discardRefassistRun(env.ctx, runId);
		expect(getRefassistRun(env.t.db, runId).run.status).toBe('discarded');
		expect(env.count('match')).toBe(0);
	});
});

describe('existing matches', () => {
	it('fills only the empty fields of a hand-entered match with the same date and teams', () => {
		const manual = seed({ discipline: 'indoor' });
		env.importPage([PAST]);
		expect(matches()).toHaveLength(1);
		expect(matches()[0]).toMatchObject({
			id: manual.id,
			source: 'manual',
			discipline: 'indoor',
			kickoff_at: '2026-09-13T12:30:00.000Z',
			class_label: 'Heren - 2e klasse'
		});
	});

	it('links an Excel match only on the owner’s choice', () => {
		const partner = createPerson(env.t.db, 'x. Voorbeeld', NOW);
		const sheet = seed({
			source: 'excel',
			matchDate: null,
			homeTeamId: null,
			awayTeamId: null,
			partnerId: partner.id,
			seqInSeason: 1
		});
		const { runId } = env.upload(PAST);
		const row = env.preview(runId).rows[0];
		expect(row).toMatchObject({ target: 'new', links: [{ matchId: sheet.id, kind: 'excel' }] });

		env.apply(runId, decide({ [`link.${row.ref}`]: sheet.id }));
		expect(matches()).toHaveLength(1);
		expect(matches()[0]).toMatchObject({ id: sheet.id, match_date: '2026-09-13' });

		// The ledger recognises it again, although it keeps its own source and external id.
		expect(env.upload(PAST).closed).toBe(true);
		expect(matches()).toHaveLength(1);
	});

	it('changes nothing on a re-upload, also after the owner edits or deletes the match', () => {
		const manual = seed();
		env.importPage([PAST]);
		updateMatch(env.t.db, manual.id, { matchDate: '2026-09-12', kickoffAt: null }, options);
		const before = env.snapshot();
		env.importPage([PAST]);
		expect(env.snapshot()).toEqual(before);
		softDeleteMatch(env.t.db, manual.id, options);
		const deleted = env.snapshot();
		env.importPage([PAST]);
		env.importPage([PAST]);
		expect(env.snapshot()).toEqual(deleted);
		expect(matches()[0].deleted_at).not.toBeNull();
	});

	it('writes a moved date, venue and status only when asked', () => {
		env.importPage([FUTURE]);
		const moved = matchCardHtml({
			id: '1002',
			home: 'Voorbeeld D1',
			date: 'zo 11 okt 2026',
			venue: 'Ander Park'
		});
		const { runId, closed } = env.upload(moved);
		expect(closed).toBe(false);
		const row = env.preview(runId).rows[0];
		expect(row.diffs.map((diff) => diff.field)).toEqual(['date', 'venue']);
		env.apply(runId);
		expect(matches()[0]).toMatchObject({ match_date: '2026-10-04' });
		expect(env.count('venue')).toBe(1);

		env.importPage([moved], decide({ [`row.${row.ref}`]: 'apply' }));
		expect(matches()[0]).toMatchObject({
			match_date: '2026-10-11',
			kickoff_at: '2026-10-11T12:30:00.000Z'
		});
		expect(env.count('venue')).toBe(2);
	});

	it('is completed by a feedback PDF, also after the kick-off moved, without a duplicate', async () => {
		env.importPage([FUTURE]);
		const dir = mkdtempSync(join(tmpdir(), 'knhb-refassist-pdf-'));
		const people = { umpire1: 'x. Voorbeeld', umpire2: 'Test Umpire', coach: null };
		const form = buildFormPdf({
			kind: 'self',
			template: 'T2',
			author: 'Test Umpire',
			people,
			home: 'Voorbeeld D1',
			away: 'Proefclub H1',
			start: '04-10-2026 15:00',
			klasse: 'Heren - Silver Cup Heren Ronde 4'
		});
		const context = { ...env.ctx, attachmentsDir: dir };
		const { runId } = await createUploadRun(context, [{ name: 'self.pdf', bytes: form }]);
		applyRun(context, runId, NO_DECISIONS);
		rmSync(dir, { recursive: true, force: true });

		expect(matches()).toHaveLength(1);
		expect(matches()[0]).toMatchObject({
			source: 'refassist',
			status: 'played',
			round: 'Ronde 4',
			class_label: 'Heren - 2e klasse'
		});
		expect(env.count('match_grade')).toBe(1);
	});
});

describe('cancellation', () => {
	it('lists a scheduled match that is gone and cancels it only on choice; undo puts it back', () => {
		env.importPage([PAST, FUTURE]);
		const { runId, closed } = env.upload(PAST);
		expect(closed).toBe(false);
		const [missing] = env.preview(runId).missing;
		expect(missing).toMatchObject({ date: '2026-10-04', cancel: false });
		env.apply(runId);
		expect(matches()[1]).toMatchObject({ status: 'scheduled' });

		const second = env.upload(PAST).runId;
		env.apply(second, decide({ [`cancel.${missing.ref}`]: 'apply' }));
		expect(matches()[1]).toMatchObject({ status: 'cancelled' });

		undoRefassistRun(env.ctx, second);
		expect(matches()[1]).toMatchObject({ status: 'scheduled', deleted_at: null });
	});
});

describe('undo', () => {
	it('hides what the run created and a later upload brings it back', () => {
		const first = env.importPage([PAST]);
		env.upload(PAST); // a run without changes in between
		expect(undoRefassistRun(env.ctx, first)).toEqual({ matchesHidden: 1 });
		expect(matches()[0].deleted_at).not.toBeNull();

		env.importPage([PAST]);
		expect(matches()).toHaveLength(1);
		expect(matches()[0].deleted_at).toBeNull();
	});

	it('leaves a match the owner deleted after the undo deleted', () => {
		const first = env.importPage([PAST]);
		undoRefassistRun(env.ctx, first);
		env.importPage([PAST]);
		softDeleteMatch(env.t.db, matches()[0].id as string, options);
		const { closed } = env.upload(PAST);
		expect(closed).toBe(true);
		expect(matches()[0].deleted_at).not.toBeNull();
	});

	it('refuses when a match changed since', () => {
		const run = env.importPage([PAST]);
		setGrade(env.t.db, matches()[0].id as string, { source: 'self', score10: 7 }, options);
		expect(() => undoRefassistRun(env.ctx, run)).toThrow(UndoBlockedError);
		expect(matches()[0].deleted_at).toBeNull();
	});
});

describe('what a card may create', () => {
	it('creates nothing at all for cards that fail', () => {
		env.importPage([
			matchCardHtml({ date: 'binnenkort' }),
			matchCardHtml({ id: '1002', away: '' }),
			matchCardHtml({ id: null })
		]);
		expect(env.snapshot()).toEqual({
			match: 0,
			revisions: 0,
			person: 0,
			person_alias: 0,
			team: 0,
			venue: 0,
			competition: 0
		});
	});

	it('resolves a team by its alias', () => {
		const team = createTeam(env.t.db, 'Testclub Heren 1', NOW);
		createTeamAlias(env.t.db, team.id, 'Testclub H1', NOW);
		env.importPage([PAST]);
		expect(matches()[0]).toMatchObject({ home_team_id: team.id });
		expect(env.count('team')).toBe(2);
	});

	it('shows a near-duplicate team as a decision and stores the alias only on choice', () => {
		const team = createTeam(env.t.db, 'Testclubb H1', NOW);
		const { runId } = env.upload(PAST);
		const name = env.preview(runId).names.find((entry) => entry.printed === 'Testclub H1')!;
		expect(name).toMatchObject({ kind: 'team', action: 'created' });
		expect(name.candidates.map((candidate) => candidate.id)).toContain(team.id);
		env.apply(runId, decide({ [`name.${name.refId}`]: team.id }));
		expect(env.rows('SELECT alias FROM team_alias')).toEqual([{ alias: 'Testclub H1' }]);
		expect(matches()[0]).toMatchObject({ home_team_id: team.id });
	});

	it('reuses an existing competition by name and asks no scope for it', () => {
		const seasonId = findOrCreateSeason(env.t.db, '2026-2027', NOW);
		const id = findOrCreateCompetition(env.t.db, 'heren - 2e  Klasse', seasonId, NOW, 'district');
		const { runId } = env.upload(PAST);
		expect(env.preview(runId).competitions).toEqual([]);
		env.apply(runId);
		expect(matches()[0]).toMatchObject({ competition_id: id });
		expect(env.rows('SELECT scope FROM competition')).toEqual([{ scope: 'district' }]);
	});
});

describe('matching, further cases', () => {
	it('creates a new match beside an Excel candidate when nothing is chosen', () => {
		const partner = createPerson(env.t.db, 'x. Voorbeeld', NOW);
		const sheet = seed({
			source: 'excel',
			matchDate: null,
			homeTeamId: null,
			awayTeamId: null,
			partnerId: partner.id,
			seqInSeason: 1
		});
		env.importPage([PAST]);
		expect(matches()).toHaveLength(2);
		expect(env.rows('SELECT match_date, home_team_id FROM match WHERE id = ?', sheet.id)).toEqual([
			{ match_date: null, home_team_id: null }
		]);
	});

	it('adds no duplicate of a match a feedback PDF made', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'knhb-refassist-pdf-'));
		const form = buildFormPdf({
			kind: 'self',
			template: 'T2',
			author: 'Test Umpire',
			people: { umpire1: 'x. Voorbeeld', umpire2: 'Test Umpire', coach: null },
			home: 'Testclub H1',
			away: 'Proefclub H1',
			start: '13-09-2026 14:30',
			klasse: 'Heren - 2e klasse'
		});
		const context = { ...env.ctx, attachmentsDir: dir };
		const { runId } = await createUploadRun(context, [{ name: 'self.pdf', bytes: form }]);
		applyRun(context, runId, NO_DECISIONS);
		rmSync(dir, { recursive: true, force: true });
		const [before] = matches();

		env.importPage([PAST]);
		expect(matches()).toHaveLength(1);
		expect(matches()[0]).toMatchObject({
			id: before.id,
			source: 'refassist_pdf',
			home_team_id: before.home_team_id,
			competition_id: before.competition_id
		});
		expect(env.count('competition')).toBe(1);
		const settled = env.snapshot();
		env.importPage([PAST]);
		expect(env.snapshot()).toEqual(settled);
	});

	it('puts the filled fields back on undo, without hiding the match', () => {
		seed();
		const [before] = matches();
		const run = env.importPage([PAST]);
		expect(matches()[0].kickoff_at).not.toBeNull();
		expect(undoRefassistRun(env.ctx, run)).toEqual({ matchesHidden: 0 });
		expect({ ...matches()[0], updated_at: null }).toEqual({ ...before, updated_at: null });
	});

	it('lists nothing as gone for a page of another season', () => {
		env.importPage([FUTURE]);
		const { runId } = env.upload(matchCardHtml({ id: '2001', date: 'zo 14 sep 2025' }));
		expect(env.preview(runId).missing).toEqual([]);
	});
});

describe('changes and held cards', () => {
	it('lists a changed partner, team, role and discipline and writes them only when asked', () => {
		env.importPage([FUTURE]);
		const changed = matchCardHtml({
			id: '1002',
			home: 'Ander D1',
			date: 'zo 4 okt 2026',
			role: 'Reserve scheidsrechter · Zaal',
			colleagues: 'z. Invaller'
		});
		const { runId, closed } = env.upload(changed);
		expect(closed).toBe(false);
		const row = env.preview(runId).rows[0];
		expect(row.diffs.map((diff) => diff.field)).toEqual(['home', 'partner', 'discipline', 'role']);
		const before = matches();
		env.apply(runId);
		expect(matches()).toEqual(before);

		env.importPage([changed], decide({ [`row.${row.ref}`]: 'apply' }));
		expect(
			env.rows(
				`SELECT t.name, p.display_name, m.discipline, m.role FROM match m
				 JOIN team t ON t.id = m.home_team_id JOIN person p ON p.id = m.partner_id`
			)
		).toEqual([
			{ name: 'Ander D1', display_name: 'z. Invaller', discipline: 'indoor', role: 'reserve' }
		]);
	});

	it('sees no difference in a partner written out in full', () => {
		const person = createPerson(env.t.db, 'Xander Voorbeeld', NOW);
		seed({ partnerId: person.id, discipline: 'outdoor' });
		const { runId } = env.upload(PAST);
		expect(env.preview(runId).rows[0].diffs).toEqual([]);
	});

	it('leaves out a card with an unrecognised marker unless it is included', () => {
		const flagged = matchCardHtml({ extra: '<span>Geannuleerd</span>' });
		const { runId, closed } = env.upload(flagged);
		expect(closed).toBe(false);
		const [row] = env.preview(runId).rows;
		expect(row).toMatchObject({ status: 'skipped', reason: 'flagged', includable: true });
		env.apply(runId);
		expect(env.count('match')).toBe(0);
		expect(env.count('team')).toBe(0);

		env.importPage([flagged], decide({ [`row.${row.ref}`]: 'apply' }));
		expect(env.count('match')).toBe(1);
	});

	it('takes the match a team choice reveals over the untouched new-match default', () => {
		const partner = createPerson(env.t.db, 'x. Voorbeeld', NOW);
		createTeam(env.t.db, 'Proefclub H1', NOW);
		createMatch(
			env.t.db,
			{
				seasonId: findOrCreateSeason(env.t.db, '2026-2027', NOW),
				scope: 'national',
				source: 'excel',
				partnerId: partner.id,
				seqInSeason: 1
			},
			options
		);
		// Not seed(): that would create the team under the card's own spelling.
		const manual = createMatch(
			env.t.db,
			{
				seasonId: findOrCreateSeason(env.t.db, '2026-2027', NOW),
				scope: 'national',
				matchDate: '2026-09-13',
				homeTeamId: createTeam(env.t.db, 'Testclubb H1', NOW).id,
				awayTeamId: env.rows<{ id: string }>("SELECT id FROM team WHERE name = 'Proefclub H1'")[0]
					.id,
				source: 'manual'
			},
			options
		);
		const { runId } = env.upload(PAST);
		const preview = env.preview(runId);
		const [row] = preview.rows;
		expect(row.links.map((link) => link.kind)).toEqual(['excel']);
		const name = preview.names.find((entry) => entry.printed === 'Testclub H1')!;

		// What the form posts when only the team is chosen: the default radio has an empty value.
		env.apply(
			runId,
			decide({ [`name.${name.refId}`]: manual.homeTeamId!, [`link.${row.ref}`]: '' })
		);
		expect(matches()).toHaveLength(2);
		expect(env.rows('SELECT class_label FROM match WHERE id = ?', manual.id)).toEqual([
			{ class_label: 'Heren - 2e klasse' }
		]);
	});

	it('forgets a link when its run is undone, also after a later run saw the card', () => {
		const partner = createPerson(env.t.db, 'x. Voorbeeld', NOW);
		const sheet = seed({
			source: 'excel',
			matchDate: null,
			homeTeamId: null,
			awayTeamId: null,
			partnerId: partner.id,
			seqInSeason: 1
		});
		const { runId } = env.upload(PAST);
		const { ref } = env.preview(runId).rows[0];
		env.apply(runId, decide({ [`link.${ref}`]: sheet.id }));
		expect(env.upload(PAST).closed).toBe(true);
		undoRefassistRun(env.ctx, runId);

		const again = env.upload(PAST).runId;
		expect(env.preview(again).rows[0]).toMatchObject({
			target: 'new',
			links: [{ matchId: sheet.id, kind: 'excel' }]
		});
		// Choosing it again counts again.
		env.apply(again, decide({ [`link.${ref}`]: sheet.id }));
		expect(env.upload(PAST).closed).toBe(true);
		expect(matches()).toHaveLength(1);
	});
});
