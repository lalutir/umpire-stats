// Saving the match form on a real migrated database. All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseMatchForm, type MatchFormData } from '../../src/lib/match-form';
import { createMatch, updateMatch } from '../../src/lib/server/db/matches';
import { createPerson, createPersonAlias } from '../../src/lib/server/import/entities';
import { loadForEdit, newMatchDefaults, suggestions } from '../../src/lib/server/matches/form-data';
import { saveEdit, saveNewMatch } from '../../src/lib/server/matches/save';
import { uuidv7 } from '../../src/lib/uuid';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
});
afterEach(() => t.close());

const context = { now: '2026-09-12T15:00:00.000Z', userId: 'owner' };

function parse(values: Record<string, string>): MatchFormData {
	const form = new FormData();
	for (const [key, value] of Object.entries(values)) form.set(key, value);
	const parsed = parseMatchForm(form, { dateRequired: values.date !== '' });
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
	return parsed.data;
}

const NEW = {
	scope: 'national',
	date: '2026-09-12',
	status: 'played',
	discipline: '',
	cardsGreen: '0',
	cardsYellow: '0',
	cardsRed: '0'
};

function create(values: Record<string, string> = {}, at = context) {
	const id = uuidv7();
	saveNewMatch(t.db, parse({ ...NEW, id, ...values }), at);
	return id;
}

/** Posts the edit form as it was loaded, with the given changes. */
function edit(id: string, changes: Record<string, string> = {}) {
	const loaded = loadForEdit(t.db, id)!.values;
	return saveEdit(t.db, id, parse({ ...loaded, ...changes }), context);
}

const all = <T = Record<string, unknown>>(sql: string) => t.sqlite.prepare(sql).all() as T[];
const count = (table: string) => all(`SELECT * FROM ${table}`).length;
const matchRow = (id: string) =>
	t.sqlite.prepare('SELECT * FROM match WHERE id = ?').get(id) as Record<string, unknown>;
const seasonOf = (id: string) =>
	(
		t.sqlite
			.prepare('SELECT label FROM season s JOIN match m ON m.season_id = s.id WHERE m.id = ?')
			.get(id) as { label: string }
	).label;

const snapshot = () => ({
	matches: count('match'),
	grades: count('match_grade'),
	revisions: count('match_revision'),
	people: count('person'),
	teams: count('team'),
	competitions: count('competition'),
	seasons: count('season'),
	tournament: count('tournament_grade')
});

describe('creating', () => {
	it('stores a manual, played match with one revision, names and cards', () => {
		const id = create({ homeTeam: 'HC Test H1', awayTeam: 'HC Proef H1', partner: 'Test Partner' });
		expect(matchRow(id)).toMatchObject({
			source: 'manual',
			status: 'played',
			match_date: '2026-09-12',
			cards_green: 0,
			cards_yellow: 0,
			cards_red: 0
		});
		expect(matchRow(id).partner_id).not.toBeNull();
		expect(snapshot()).toMatchObject({ matches: 1, revisions: 1, people: 1, teams: 2 });
	});

	it('writes nothing for the same id posted again', () => {
		const data = parse({
			...NEW,
			id: uuidv7(),
			partner: 'Test Partner',
			'grade.self.score': '8'
		});
		expect(saveNewMatch(t.db, data, context).already).toBe(false);
		const before = snapshot();
		expect(saveNewMatch(t.db, data, context).already).toBe(true);
		expect(snapshot()).toEqual(before);
		expect(before).toMatchObject({ matches: 1, grades: 1, people: 1 });
	});

	it('reuses a person by case, spacing, accents and alias', () => {
		const person = createPerson(t.db, 'Zoë Teststra', context.now);
		createPersonAlias(t.db, person.id, 'Zo Teststra', context.now);
		for (const partner of ['  zoe   TESTSTRA ', 'Zo Teststra']) {
			expect(matchRow(create({ partner })).partner_id).toBe(person.id);
		}
		expect(count('person')).toBe(1);
	});

	it('leaves cards and score unknown for a scheduled match', () => {
		const id = create({ status: 'scheduled', homeScore: '2' });
		expect(matchRow(id)).toMatchObject({
			status: 'scheduled',
			cards_green: null,
			cards_red: null,
			home_score: null
		});
	});

	it('suggests each existing person once as partner', () => {
		createPerson(t.db, 'Bert Voorbeeld', context.now);
		create({ partner: 'Anna Proef' });
		create({ partner: '  anna   PROEF ' });
		expect(suggestions(t.db).partners).toEqual(['Anna Proef', 'Bert Voorbeeld']);
	});

	it('derives the season from the date, from 1 August', () => {
		expect(seasonOf(create({ date: '2026-07-31' }))).toBe('2025-2026');
		expect(seasonOf(create({ date: '2026-08-01' }))).toBe('2026-2027');
		expect(count('season')).toBe(2);
	});

	it('stores item grades with their raw points and form version', () => {
		create({
			'grade.home_team.item.wedstrijdmanagement': '3',
			'grade.home_team.item.toepassing_spelregels': '4',
			'grade.home_team.item.persoonlijkheid': '2'
		});
		expect(
			all('SELECT source, score_10, raw_total, raw_max, form_version FROM match_grade')
		).toEqual([
			{ source: 'home_team', score_10: 6, raw_total: 9, raw_max: 15, form_version: 'v2_1to5' }
		]);
	});

	it('takes scope and discipline defaults from the latest manual match', () => {
		const now = new Date('2026-09-12T22:30:00Z'); // 13 September in Amsterdam
		expect(newMatchDefaults(t.db, now)).toMatchObject({
			scope: 'national',
			discipline: '',
			date: '2026-09-13'
		});
		create({ discipline: 'indoor' }, { ...context, now: '2026-09-01T10:00:00.000Z' });
		create(
			{ scope: 'international', discipline: 'outdoor' },
			{ ...context, now: '2026-09-02T10:00:00.000Z' }
		);
		expect(newMatchDefaults(t.db, now)).toMatchObject({
			scope: 'international',
			discipline: 'outdoor'
		});
	});
});

describe('editing', () => {
	it('writes no revision for an unchanged save, and keeps unknown cards unknown', () => {
		const id = create({ partner: 'Test Partner', competition: 'Heren - Testklasse' });
		updateMatch(t.db, id, { cardsGreen: null, cardsYellow: null, cardsRed: null });
		const before = snapshot();
		edit(id);
		expect(snapshot()).toEqual(before);
		expect(matchRow(id).cards_green).toBeNull();
	});

	it('sets only the card the owner sets on a match with unknown cards', () => {
		const id = create();
		updateMatch(t.db, id, { cardsGreen: null, cardsYellow: null, cardsRed: null });
		edit(id, { cardsYellow: '1' });
		expect(matchRow(id)).toMatchObject({ cards_green: null, cards_yellow: 1, cards_red: null });
	});

	it('leaves an imported match and its item scores alone, on an unchanged and a changed save', () => {
		const id = create();
		t.sqlite
			.prepare(
				"INSERT INTO venue (id, name, created_at, updated_at) VALUES ('venue-1', 'Proefveld', ?, ?)"
			)
			.run(context.now, context.now);
		const imported = createMatch(t.db, {
			source: 'excel',
			externalId: 'excel:test:1',
			seasonId: matchRow(id).season_id as string,
			scope: 'national',
			status: 'played',
			kickoffAt: '2026-09-12T10:00:00Z',
			venueId: 'venue-1',
			poule: 'B'
		}).id;
		edit(imported, {
			'grade.partner.item.wedstrijdmanagement': '3',
			'grade.partner.item.toepassing_spelregels': '3',
			'grade.partner.item.persoonlijkheid': '4',
			'grade.partner.item.samenwerken': '4'
		});
		const revisions = count('match_revision');
		edit(imported);
		expect(count('match_revision')).toBe(revisions);
		edit(imported, { notes: 'Later aangevuld' });
		expect(matchRow(imported)).toMatchObject({
			source: 'excel',
			external_id: 'excel:test:1',
			kickoff_at: '2026-09-12T10:00:00.000Z',
			venue_id: 'venue-1',
			poule: 'B',
			cards_green: null
		});
		expect(all('SELECT raw_total, raw_max, form_version FROM match_grade')).toEqual([
			{ raw_total: 14, raw_max: 20, form_version: 'v2_1to5' }
		]);
	});

	it('keeps kickoff, class label and item scores it does not show', () => {
		const id = create({
			'grade.self.item.wedstrijdmanagement': '3',
			'grade.self.item.toepassing_spelregels': '4',
			'grade.self.item.persoonlijkheid': '4',
			'grade.self.item.samenwerken': '5'
		});
		updateMatch(t.db, id, { kickoffAt: '2026-09-12T10:00:00Z', poule: 'B' });
		edit(id, { notes: 'Later aangevuld', 'grade.self.score': '8' });
		expect(matchRow(id)).toMatchObject({ kickoff_at: '2026-09-12T10:00:00.000Z', poule: 'B' });
		expect(all('SELECT raw_total FROM match_grade')).toEqual([{ raw_total: 16 }]);
	});

	it('completes a scheduled match and adds grades, each with a revision', () => {
		const id = create({ status: 'scheduled' });
		edit(id, { status: 'played', cardsGreen: '2', 'grade.coach.score': '7,5' });
		expect(matchRow(id)).toMatchObject({ status: 'played', cards_green: 2, cards_red: null });
		expect(count('match_revision')).toBe(3);
	});

	it('clears cards and score when a played match goes back to scheduled', () => {
		const id = create({ cardsGreen: '2', homeScore: '3', awayScore: '1' });
		edit(id, { status: 'scheduled' });
		expect(matchRow(id)).toMatchObject({
			status: 'scheduled',
			cards_green: null,
			cards_yellow: null,
			cards_red: null,
			home_score: null,
			away_score: null
		});
		expect(count('match_revision')).toBe(2);
	});

	it('replaces item data by a different typed grade', () => {
		const id = create({
			'grade.home_team.item.wedstrijdmanagement': '3',
			'grade.home_team.item.toepassing_spelregels': '4',
			'grade.home_team.item.persoonlijkheid': '2'
		});
		edit(id, { 'grade.home_team.score': '9' });
		expect(all('SELECT score_10, raw_total, item_scores_json FROM match_grade')).toEqual([
			{ score_10: 9, raw_total: null, item_scores_json: null }
		]);
	});

	it('refuses a date against the kickoff and scheduled with grades, writing nothing', () => {
		const id = create({ 'grade.self.score': '8' });
		const before = snapshot();
		expect(() => edit(id, { status: 'scheduled', partner: 'New Name' })).toThrow(
			'grades_not_played'
		);
		updateMatch(t.db, id, { kickoffAt: '2026-09-12T10:00:00Z' });
		expect(() => edit(id, { date: '2026-09-13' })).toThrow('date_kickoff');
		expect(snapshot()).toEqual({ ...before, revisions: before.revisions + 1 });
	});

	it('rejects a stale page that would change something, and accepts a repeated save', () => {
		const id = create();
		const loaded = loadForEdit(t.db, id)!.values;
		const first = parse({ ...loaded, partner: 'Test Partner', 'grade.self.score': '8' });
		saveEdit(t.db, id, first, context);
		const before = snapshot();
		expect(saveEdit(t.db, id, first, context)).toBe(true); // the retry changes nothing
		const stale = parse({ ...loaded, partner: 'Someone Else', notes: 'old page' });
		expect(() => saveEdit(t.db, id, stale, context)).toThrow('stale');
		expect(snapshot()).toEqual(before);
	});

	it('moves the competition with the season when the date changes', () => {
		const id = create({ competition: 'Heren - Testklasse' });
		edit(id, { date: '2027-09-12' });
		expect(seasonOf(id)).toBe('2027-2028');
		const competition = t.sqlite
			.prepare(
				'SELECT c.name, s.label FROM match m JOIN competition c ON c.id = m.competition_id JOIN season s ON s.id = c.season_id WHERE m.id = ?'
			)
			.get(id);
		expect(competition).toEqual({ name: 'Heren - Testklasse', label: '2027-2028' });
	});
});

describe('the tournament grade', () => {
	const INTERNATIONAL = { scope: 'international', tournament: 'Test Cup' };
	const rows = () =>
		all('SELECT score_10, deleted_at FROM tournament_grade ORDER BY created_at, id');

	it('is stored once per tournament and season, and a change replaces it', () => {
		create({ ...INTERNATIONAL, tournamentGrade: '7,4', 'grade.self.score': '9' });
		expect(count('match_grade')).toBe(0);
		const second = create({
			...INTERNATIONAL,
			tournament: 'test  cup',
			tournamentGrade: '7,4',
			tournamentGradeShown: '7,4'
		});
		expect(rows()).toEqual([{ score_10: 7.4, deleted_at: null }]);
		edit(second, { tournamentGrade: '8' });
		expect(rows()).toEqual([
			{ score_10: 7.4, deleted_at: context.now },
			{ score_10: 8, deleted_at: null }
		]);
	});

	it('writes nothing for an untouched pre-fill with many decimals', () => {
		const id = create({ ...INTERNATIONAL, tournamentGrade: '6,666666666666667' });
		expect(loadForEdit(t.db, id)!.values.tournamentGrade).toBe('6,666666666666667');
		const before = snapshot();
		edit(id);
		expect(snapshot()).toEqual(before);
	});
});
