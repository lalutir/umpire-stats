// Merging duplicate teams and venues. All names are fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCompetition } from '../../src/lib/server/db/competitions';
import { nameRefId } from '../../src/lib/server/import/execute';
import {
	createMatch,
	InvalidMatchError,
	restoreRevision,
	softDeleteMatch,
	updateMatch
} from '../../src/lib/server/db/matches';
import { listMergeItems, mergeRecords, previewMerge } from '../../src/lib/server/db/merge';
import {
	createTeam,
	createTeamAlias,
	findOrCreateSeason,
	findOrCreateVenue
} from '../../src/lib/server/import/entities';
import { applyRun, createUploadRun, type RunContext } from '../../src/lib/server/import/runs';
import { InvalidDecisionError, NO_DECISIONS } from '../../src/lib/server/import/types';
import { saveNewMatch } from '../../src/lib/server/matches/save';
import { parseMatchForm } from '../../src/lib/match-form';
import { uuidv7 } from '../../src/lib/uuid';
import { all, auditActions, manageContext, refusal } from '../helpers/manage';
import { buildFormPdf } from '../helpers/refassist-pdf';
import { createTestDb, type TestDb } from '../helpers/test-db';

const NOW = '2026-09-14T10:00:00.000Z';
let t: TestDb;
let season: string;
beforeEach(() => {
	t = createTestDb();
	season = findOrCreateSeason(t.db, '2026-2027', NOW);
});
afterEach(() => t.close());

const team = (name: string) => createTeam(t.db, name, NOW).id;
const match = (values: Partial<Parameters<typeof createMatch>[1]>) =>
	createMatch(t.db, { seasonId: season, scope: 'national', ...values }).id;
const count = (table: string) => all(t, `SELECT id FROM ${table}`).length;
const sides = (id: string) =>
	all(t, 'SELECT home_team_id, away_team_id FROM match WHERE id = ?', id)[0];
const revisions = (id: string) =>
	all(t, 'SELECT reason FROM match_revision WHERE match_id = ?', id).length;
const merge = (source: string, target: string, expected: number) =>
	mergeRecords(manageContext(t), 'team', source, target, expected);
const aliasesOf = (kind: 'team' | 'venue', id: string) =>
	listMergeItems(t.db, kind).find((item) => item.id === id)!.aliases;
const state = () => ({
	matches: all(t, 'SELECT * FROM match ORDER BY id'),
	teams: all(t, 'SELECT * FROM team ORDER BY id'),
	aliases: all(t, 'SELECT * FROM team_alias ORDER BY id'),
	revisions: count('match_revision'),
	audit: count('audit_log')
});

describe('merging teams', () => {
	it('re-points every match with one revision each, keeps the names and retires the source', () => {
		const target = team('HC Proefveld H1');
		const source = team('Proefveld Heren 1');
		const other = team('HC Testduin H1');
		createTeamAlias(t.db, source, 'Proefveld H1', NOW);
		// Already an alias of the target: copying it again would break the unique index.
		createTeamAlias(t.db, target, 'proefveld h1', NOW);
		const live = match({ homeTeamId: source, awayTeamId: other });
		const deleted = match({ homeTeamId: other, awayTeamId: source });
		softDeleteMatch(t.db, deleted);
		const untouched = match({ homeTeamId: target, awayTeamId: other });
		const before = [revisions(live), revisions(deleted), revisions(untouched)];

		expect(previewMerge(t.db, 'team', source, target)).toMatchObject({ count: 2 });
		expect(merge(source, target, 2)).toBe(2);

		expect(sides(live)).toEqual({ home_team_id: target, away_team_id: other });
		expect(sides(deleted)).toEqual({ home_team_id: other, away_team_id: target });
		expect([revisions(live), revisions(deleted), revisions(untouched)]).toEqual([
			before[0] + 1,
			before[1] + 1,
			before[2]
		]);
		expect(all(t, 'SELECT deleted_at, merged_into_id FROM team WHERE id = ?', source)).toEqual([
			{ deleted_at: NOW, merged_into_id: target }
		]);
		expect(aliasesOf('team', target).sort()).toEqual(['Proefveld Heren 1', 'proefveld h1']);
		expect(
			all(t, 'SELECT id FROM team_alias WHERE team_id = ? AND deleted_at IS NULL', source)
		).toEqual([]);
		expect(auditActions(t)).toEqual(['team.merge']);
		expect(all(t, 'SELECT entity_id, detail_json FROM audit_log')).toEqual([
			{ entity_id: source, detail_json: '{"count":2}' }
		]);
	});

	it('refuses, with nothing changed, itself, a gone record, home = away and a changed count', () => {
		const a = team('HC Alfa H1');
		const b = team('HC Alfa H2');
		const gone = team('HC Weg H1');
		merge(gone, a, 0);
		softDeleteMatch(t.db, match({ homeTeamId: a, awayTeamId: b }));
		match({ homeTeamId: team('HC Beta H1'), awayTeamId: null });
		const c = team('HC Gamma H1');
		match({ homeTeamId: c });
		const before = state();

		expect(refusal(() => merge(a, a, 1))).toBe('target:same');
		expect(refusal(() => merge(gone, a, 0))).toBe('source:not_found');
		expect(refusal(() => merge(c, gone, 1))).toBe('target:not_found');
		expect(refusal(() => merge(a, b, 1))).toBe('target:home_away');
		expect(refusal(() => merge(c, a, 0))).toBe('_form:count_changed');
		expect(state()).toEqual(before);
	});

	it('resolves the old name in a saved form without creating a team', () => {
		const target = team('HC Proefveld H1');
		merge(team('Proefveld Heren 1'), target, 0);
		const teams = count('team');
		const form = new FormData();
		const id = uuidv7();
		for (const [key, value] of Object.entries({
			id,
			scope: 'national',
			date: '2026-09-12',
			status: 'played',
			discipline: '',
			homeTeam: 'proefveld heren 1'
		})) {
			form.set(key, value);
		}
		const parsed = parseMatchForm(form, { dateRequired: true });
		if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
		saveNewMatch(t.db, parsed.data, { now: NOW, userId: 'owner' });
		expect(sides(id)).toMatchObject({ home_team_id: target });
		expect(count('team')).toBe(teams);
	});

	it('restores an older version onto the surviving team, through a chain of merges', () => {
		const first = team('HC Een H1');
		const second = team('HC Twee H1');
		const third = team('HC Drie H1');
		const id = match({ homeTeamId: first, notes: 'Eerste' });
		updateMatch(t.db, id, { notes: 'Tweede' });
		merge(first, second, 1);
		merge(second, third, 1);
		const latest = revisions(id);
		expect(restoreRevision(t.db, id, 1, latest)).toEqual({ changed: true });
		expect(sides(id)).toMatchObject({ home_team_id: third });
	});

	it('refuses a restore that would make home and away the same team', () => {
		const a = team('HC Alfa H1');
		const b = team('HC Beta H1');
		const c = team('HC Gamma H1');
		const id = match({ homeTeamId: a, awayTeamId: b });
		updateMatch(t.db, id, { awayTeamId: c });
		merge(b, a, 0);
		const before = state();
		expect(() => restoreRevision(t.db, id, 1, revisions(id))).toThrow(InvalidMatchError);
		expect(state()).toEqual(before);
	});
});

describe('merging venues', () => {
	it('moves the matches and keeps the old name resolving to the target', () => {
		const target = findOrCreateVenue(t.db, 'Sportpark Proef', null, NOW);
		const source = findOrCreateVenue(t.db, 'Proefpark', 'Utrecht', NOW);
		const id = match({ venueId: source });

		expect(mergeRecords(manageContext(t), 'venue', source, target, 1)).toBe(1);

		expect(all(t, 'SELECT venue_id FROM match WHERE id = ?', id)).toEqual([{ venue_id: target }]);
		expect(all(t, 'SELECT city FROM venue WHERE id = ?', target)).toEqual([{ city: 'Utrecht' }]);
		expect(aliasesOf('venue', target)).toEqual(['Proefpark']);
		expect(findOrCreateVenue(t.db, 'PROEFPARK', null, NOW)).toBe(target);
		expect(count('venue')).toBe(2);
		expect(auditActions(t)).toEqual(['venue.merge']);
	});

	it('restores an older version onto the surviving venue', () => {
		const target = findOrCreateVenue(t.db, 'Sportpark Proef', null, NOW);
		const source = findOrCreateVenue(t.db, 'Proefpark', null, NOW);
		const id = match({ venueId: source, notes: 'Eerste' });
		updateMatch(t.db, id, { notes: 'Tweede' });
		mergeRecords(manageContext(t), 'venue', source, target, 1);

		expect(restoreRevision(t.db, id, 1, revisions(id))).toEqual({ changed: true });

		expect(all(t, 'SELECT venue_id, notes FROM match WHERE id = ?', id)).toEqual([
			{ venue_id: target, notes: 'Eerste' }
		]);
	});
});

describe('a PDF import after a merge', () => {
	it('resolves the old team and venue names and creates nothing new', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'knhb-attachments-'));
		const context: RunContext = {
			db: t.db,
			now: () => new Date(NOW),
			userId: null,
			attachmentsDir: dir
		};
		try {
			const bytes = buildFormPdf({
				kind: 'self',
				template: 'T2',
				author: 'Test Umpire',
				people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' },
				home: 'Oude Naam H1',
				away: 'HC Testduin H1',
				accommodation: 'Oud Park [veld 2]'
			});
			const home = team('HC Nieuwe Naam H1');
			merge(team('Oude Naam H1'), home, 0);
			const venue = findOrCreateVenue(t.db, 'Nieuw Park', null, NOW);
			mergeRecords(
				manageContext(t),
				'venue',
				findOrCreateVenue(t.db, 'Oud Park', null, NOW),
				venue,
				0
			);
			const before = { teams: count('team'), venues: count('venue') };

			const { runId } = await createUploadRun(context, [{ name: 'self.pdf', bytes }]);
			applyRun(context, runId, NO_DECISIONS);

			expect(all(t, 'SELECT home_team_id, venue_id FROM match')).toEqual([
				{ home_team_id: home, venue_id: venue }
			]);
			// The away team is new; nothing was made for the two old names.
			expect(count('team')).toBe(before.teams + 1);
			expect(count('venue')).toBe(before.venues);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('a PDF preview made before a merge', () => {
	it('cannot choose the merged-away team, and a district competition is reused', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'knhb-attachments-'));
		const context: RunContext = {
			db: t.db,
			now: () => new Date(NOW),
			userId: null,
			attachmentsDir: dir
		};
		try {
			const competition = createCompetition(manageContext(t), {
				name: 'Jongens O14 - Topklasse',
				season,
				scope: 'district',
				discipline: null,
				level: null,
				classGroup: null
			});
			const source = team('HC Proefveld H1');
			const bytes = buildFormPdf({
				kind: 'self',
				template: 'T2',
				author: 'Test Umpire',
				people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' },
				home: 'HC Proefvelt H1',
				klasse: 'Jongens O14 - Topklasse'
			});
			const { runId } = await createUploadRun(context, [{ name: 'self.pdf', bytes }]);
			merge(source, team('HC Anders H1'), 0);
			const choice = { [nameRefId('team', 'HC Proefvelt H1')]: source };

			expect(() => applyRun(context, runId, { ...NO_DECISIONS, names: choice })).toThrow(
				InvalidDecisionError
			);
			expect(count('match')).toBe(0);

			applyRun(context, runId, NO_DECISIONS);
			expect(all(t, 'SELECT competition_id FROM match')).toEqual([{ competition_id: competition }]);
			expect(count('competition')).toBe(1);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
