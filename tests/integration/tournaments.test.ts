// Tournaments by hand and the link of a match to them, on a real migrated database. All names are
// fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCompetition, updateCompetition } from '../../src/lib/server/db/competitions';
import {
	InvalidMatchError,
	createMatch,
	restoreMatch,
	restoreRevision,
	softDeleteMatch,
	updateMatch
} from '../../src/lib/server/db/matches';
import { mergeRecords } from '../../src/lib/server/db/merge';
import { latestRevision } from '../../src/lib/server/db/revisions';
import { ManageError, type ManageContext } from '../../src/lib/server/db/seasons';
import { tableNames } from '../../src/lib/server/db/tables';
import {
	addDay,
	createTournament,
	listTournaments,
	setDayNote,
	softDeleteTournament,
	softDeleteTournamentDay,
	updateDay,
	updateTournament
} from '../../src/lib/server/db/tournaments';
import { findOrCreateSeason, findOrCreateVenue } from '../../src/lib/server/import/entities';
import { buildHistory } from '../../src/lib/server/matches/history';
import { suggestions } from '../../src/lib/server/matches/form-data';
import { applyOutbox, outboxSchema } from '../../src/lib/server/matches/sync';
import { saveNewMatch } from '../../src/lib/server/matches/save';
import { tournamentMatches } from '../../src/lib/server/tournaments/summary';
import { parseMatchForm } from '../../src/lib/match-form';
import type { TournamentInput } from '../../src/lib/tournament-form';
import { uuidv7 } from '../../src/lib/uuid';
import { createTestDb, type TestDb } from '../helpers/test-db';

const NOW = '2026-09-14T10:00:00.000Z';

let t: TestDb;
let context: ManageContext;
let seasonId: string;
beforeEach(() => {
	t = createTestDb();
	context = { db: t.db, now: () => new Date(NOW), userId: null };
	seasonId = findOrCreateSeason(t.db, '2026-2027', NOW);
});
afterEach(() => t.close());

const input = (over: Partial<TournamentInput> = {}): TournamentInput => ({
	name: 'NK Proef',
	season: seasonId,
	discipline: null,
	scope: 'national',
	venue: null,
	competition: null,
	...over
});
const refused = (run: () => unknown) => {
	try {
		run();
	} catch (error) {
		if (error instanceof ManageError) return error.code;
		throw error;
	}
	return 'accepted';
};
const count = (table: string, where = '') =>
	(t.sqlite.prepare(`SELECT count(*) n FROM ${table} ${where}`).get() as { n: number }).n;
const newMatch = (over: Parameters<typeof createMatch>[1] | object = {}) =>
	createMatch(t.db, { seasonId, scope: 'national', matchDate: '2026-09-12', ...over });

function formData(values: Record<string, string>) {
	const form = new FormData();
	for (const [key, value] of Object.entries({
		scope: 'national',
		status: 'played',
		date: '2026-09-12',
		then: 'list',
		...values
	})) {
		form.set(key, value);
	}
	const parsed = parseMatchForm(form, { dateRequired: true });
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
	return parsed.data;
}

describe('tournaments by hand', () => {
	it('are created, changed and soft deleted with their days and notes', () => {
		const id = createTournament(context, input());
		const day = addDay(context, id, '2026-09-12');
		setDayNote(context, id, day, 'Mooi\nweer');
		setDayNote(context, id, day, 'Regen');
		expect(count('tournament_day_note')).toBe(2);
		expect(count('tournament_day_note', 'WHERE deleted_at IS NULL')).toBe(1);

		updateTournament(context, id, input({ name: 'NK Anders' }));
		updateDay(context, id, day, '2026-09-13');
		expect(listTournaments(t.db)[0]).toMatchObject({
			name: 'NK Anders',
			days: [{ id: day, date: '2026-09-13' }]
		});

		softDeleteTournamentDay(context, id, day);
		softDeleteTournament(context, id);
		expect(listTournaments(t.db)).toEqual([]);
		expect([count('tournament'), count('tournament_day')]).toEqual([1, 1]);
		expect(count('audit_log', "WHERE action LIKE 'tournament.%'")).toBeGreaterThanOrEqual(7);
	});

	it('refuse a second day on a date, a day outside the season and changes under matches', () => {
		const id = createTournament(context, input());
		const day = addDay(context, id, '2026-09-12');
		expect(refused(() => addDay(context, id, '2026-09-12'))).toBe('day_exists');
		expect(refused(() => addDay(context, id, '2027-09-12'))).toBe('day_season');

		newMatch({ tournamentId: id, tournamentDayId: day });
		const next = findOrCreateSeason(t.db, '2027-2028', NOW);
		expect(refused(() => softDeleteTournament(context, id))).toBe('in_use');
		expect(refused(() => softDeleteTournamentDay(context, id, day))).toBe('day_in_use');
		expect(refused(() => updateDay(context, id, day, '2026-09-13'))).toBe('day_in_use');
		expect(refused(() => updateTournament(context, id, input({ season: next })))).toBe('in_use');
	});

	it('keep their season while a day falls outside the new one', () => {
		const id = createTournament(context, input());
		const day = addDay(context, id, '2026-09-12');
		const next = findOrCreateSeason(t.db, '2027-2028', NOW);
		expect(refused(() => updateTournament(context, id, input({ season: next })))).toBe(
			'days_outside_season'
		);
		softDeleteTournamentDay(context, id, day);
		updateTournament(context, id, input({ season: next }));
		expect(listTournaments(t.db)).toMatchObject([{ seasonId: next }]);
	});

	it('keep a competition in its season while a tournament refers to it', () => {
		const competitionId = createCompetition(context, {
			name: 'Proefklasse',
			season: seasonId,
			scope: 'national',
			discipline: null,
			level: null,
			classGroup: null
		});
		expect(refused(() => createTournament(context, input({ competition: competitionId })))).toBe(
			'wrong_competition'
		);
		t.sqlite.prepare("UPDATE competition SET scope = 'international'").run();
		createTournament(context, input({ scope: 'international', competition: competitionId }));
		expect(
			refused(() =>
				createTournament(context, input({ scope: 'international', competition: competitionId }))
			)
		).toBe('competition_taken');
		const next = findOrCreateSeason(t.db, '2027-2028', NOW);
		t.sqlite.prepare("UPDATE competition SET scope = 'national'").run();
		expect(
			refused(() =>
				updateCompetition(context, competitionId, {
					name: 'Proefklasse',
					season: next,
					scope: 'national',
					discipline: null,
					level: null,
					classGroup: null
				})
			)
		).toBe('season_used');
	});

	it('follow a venue merge, and are part of every table walk', () => {
		const source = findOrCreateVenue(t.db, 'Proefpark', null, NOW);
		const target = findOrCreateVenue(t.db, 'Proefveld', null, NOW);
		createTournament(context, input({ venue: source }));
		mergeRecords(context, 'venue', source, target, 0);
		expect(listTournaments(t.db)[0].venueId).toBe(target);
		expect(tableNames(t.sqlite)).toEqual(
			expect.arrayContaining(['tournament', 'tournament_day', 'tournament_day_note'])
		);
	});
});

describe('the link of a match', () => {
	it('refuses a day of another tournament or on another date', () => {
		const one = createTournament(context, input());
		const two = createTournament(context, input({ name: 'Ander' }));
		const day = addDay(context, two, '2026-09-12');
		const own = addDay(context, one, '2026-09-13');
		const row = newMatch();
		for (const tournamentDayId of [day, own]) {
			expect(() => updateMatch(t.db, row.id, { tournamentId: one, tournamentDayId })).toThrow(
				InvalidMatchError
			);
		}
		expect(() => updateMatch(t.db, row.id, { tournamentDayId: own })).toThrow(InvalidMatchError);
		expect(latestRevision(t.db, row.id)).toBe(1);
	});

	it('writes one revision per change, shows it, restores it and follows the date', () => {
		const id = createTournament(context, input());
		const first = addDay(context, id, '2026-09-12');
		const second = addDay(context, id, '2026-09-13');
		const row = newMatch();

		updateMatch(t.db, row.id, { tournamentId: id, tournamentDayId: first });
		expect(latestRevision(t.db, row.id)).toBe(2);
		expect(buildHistory(t.db, row.id)[0].changes).toEqual([
			{ label: 'Gekoppeld toernooi', before: '–', after: 'NK Proef' },
			{ label: 'Toernooidag', before: '–', after: '12-09-2026' }
		]);

		expect(updateMatch(t.db, row.id, { matchDate: '2026-09-13' }).tournamentDayId).toBe(second);
		expect(updateMatch(t.db, row.id, { matchDate: '2026-09-14' })).toMatchObject({
			tournamentId: id,
			tournamentDayId: null
		});

		restoreRevision(t.db, row.id, 1, latestRevision(t.db, row.id));
		expect(t.sqlite.prepare('SELECT tournament_id, tournament_day_id FROM match').get()).toEqual({
			tournament_id: null,
			tournament_day_id: null
		});
		restoreRevision(t.db, row.id, 2, latestRevision(t.db, row.id));
		expect(t.sqlite.prepare('SELECT tournament_day_id d FROM match').get()).toEqual({ d: first });
	});

	it('is cleared when a deleted match comes back after its tournament was removed', () => {
		const id = createTournament(context, input());
		const row = newMatch({ tournamentId: id });
		softDeleteMatch(t.db, row.id);
		expect(tournamentMatches(t.db, id)).toEqual([]);
		softDeleteTournament(context, id);
		expect(restoreMatch(t.db, row.id).tournamentId).toBeNull();
	});

	it('is set by the match form, and kept, moved or cleared through the outbox', () => {
		const id = createTournament(context, input());
		const save = { userId: 'owner', now: NOW };
		const matchId = uuidv7();
		saveNewMatch(t.db, formData({ id: matchId, tournamentLink: id }), save);
		expect(listTournaments(t.db)[0].days.map((day) => day.date)).toEqual(['2026-09-12']);
		expect(tournamentMatches(t.db, id).map((row) => row.id)).toEqual([matchId]);
		expect(suggestions(t.db).events).toEqual([{ id, name: 'NK Proef', season: '2026-2027' }]);

		const send = (fields: Record<string, string>) =>
			applyOutbox(
				t.db,
				outboxSchema.parse({
					id: matchId,
					userId: 'owner',
					mode: 'edit',
					fields,
					touched: Object.keys(fields)
				}),
				save
			);
		const linked = () =>
			t.sqlite.prepare('SELECT tournament_id t, tournament_day_id d FROM match').get() as {
				t: string | null;
				d: string | null;
			};

		// untouched: left as it is
		expect(send({ notes: 'Later' }).status).toBe(200);
		expect(linked().t).toBe(id);
		// a new date gets its day
		send({ date: '2026-09-13' });
		expect(listTournaments(t.db)[0].days).toHaveLength(2);
		expect(linked().d).toBe(listTournaments(t.db)[0].days[1].id);
		// cleared, and a replay writes nothing
		send({ tournamentLink: '' });
		const revision = latestRevision(t.db, matchId);
		send({ tournamentLink: '' });
		expect(linked()).toEqual({ t: null, d: null });
		expect(latestRevision(t.db, matchId)).toBe(revision);
		// set again
		send({ tournamentLink: id });
		expect(linked().t).toBe(id);
		expect(send({ tournamentLink: uuidv7() })).toMatchObject({
			status: 400,
			body: { errors: { tournamentLink: 'tournament' } }
		});
	});
});
