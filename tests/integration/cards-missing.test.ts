import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countCardsMissing, listCardsMissing } from '../../src/lib/server/db/match-queries';
import { createMatch, softDeleteMatch, updateMatch } from '../../src/lib/server/db/matches';
import { loadSeed, type Seed } from '../fixtures/seed';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
let seed: Seed;
const at = { now: () => '2026-09-05T12:00:00.000Z' };

beforeEach(() => {
	t = createTestDb();
	seed = loadSeed(t.db);
});
afterEach(() => t.close());

describe('the cards-missing worklist', () => {
	it('lists played matches with an unknown card count, never a known zero', () => {
		const ids = listCardsMissing(t.db, 100).map((item) => item.match.id);
		expect(ids).toContain(seed.matches.noGrades); // unknown (NULL) cards
		expect(ids).not.toContain(seed.matches.oneGrade); // known to be zero
		expect(countCardsMissing(t.db)).toBe(ids.length);
	});

	it('leaves out soft deleted matches', () => {
		expect(listCardsMissing(t.db, 100).map((item) => item.match.id)).not.toContain(
			seed.matches.deleted
		);
	});

	it('drops a match once all three counts are known, zero included', () => {
		const before = countCardsMissing(t.db);
		updateMatch(t.db, seed.matches.noGrades, { cardsGreen: 0, cardsYellow: 0, cardsRed: 0 }, at);
		expect(countCardsMissing(t.db)).toBe(before - 1);
	});

	it('keeps a match with only some counts known', () => {
		updateMatch(t.db, seed.matches.noGrades, { cardsGreen: 2 }, at);
		expect(listCardsMissing(t.db, 100).map((item) => item.match.id)).toContain(
			seed.matches.noGrades
		);
	});

	it('leaves out matches that were not played', () => {
		const cancelled = createMatch(
			t.db,
			{ seasonId: seed.seasons.current, scope: 'national', status: 'cancelled' },
			at
		);
		expect(listCardsMissing(t.db, 100).map((item) => item.match.id)).not.toContain(cancelled.id);
	});

	it('hides a match that is deleted later', () => {
		const before = countCardsMissing(t.db);
		softDeleteMatch(t.db, seed.matches.noGrades, at);
		expect(countCardsMissing(t.db)).toBe(before - 1);
	});

	it('pages: newest first, no overlap, nothing lost', () => {
		const season = seed.seasons.current;
		const created = [1, 2, 3, 4, 5].map((day) =>
			createMatch(
				t.db,
				{
					seasonId: season,
					scope: 'national',
					status: 'played',
					kickoffAt: `2026-10-0${day}T10:00:00Z`,
					matchDate: `2026-10-0${day}`
				},
				at
			)
		);
		const all = listCardsMissing(t.db, 100).map((item) => item.match.id);
		const pageOne = listCardsMissing(t.db, 2, 0).map((item) => item.match.id);
		const pageTwo = listCardsMissing(t.db, 2, 2).map((item) => item.match.id);
		expect([...pageOne, ...pageTwo]).toEqual(all.slice(0, 4));
		expect(pageOne[0]).toBe(created[4].id); // 5 October first
	});

	it('names the teams when the match has them', () => {
		const home = t.sqlite.prepare('SELECT id FROM team ORDER BY name LIMIT 1').get() as {
			id: string;
		};
		const away = t.sqlite.prepare('SELECT id FROM team ORDER BY name DESC LIMIT 1').get() as {
			id: string;
		};
		updateMatch(t.db, seed.matches.noGrades, { homeTeamId: home.id, awayTeamId: away.id }, at);
		const item = listCardsMissing(t.db, 100).find(
			(entry) => entry.match.id === seed.matches.noGrades
		);
		expect(item?.homeName).toEqual(expect.any(String));
		expect(item?.awayName).toEqual(expect.any(String));
	});
});
