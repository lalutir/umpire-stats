import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	countMatches,
	getMatch,
	listGrades,
	listGradesForStatistics,
	listMatches,
	matchOverallGrade
} from '../../src/lib/server/db/match-queries';
import { loadSeed, type Seed } from '../fixtures/seed';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
let seed: Seed;
beforeEach(() => {
	t = createTestDb();
	seed = loadSeed(t.db);
});
afterEach(() => t.close());

const rows = (sql: string) => t.sqlite.prepare(sql).all() as Array<Record<string, unknown>>;

describe('seed fixture', () => {
	it('loads into a fresh migrated database with two seasons', () => {
		expect(rows('SELECT label FROM season ORDER BY label')).toEqual([
			{ label: '2025-2026' },
			{ label: '2026-2027' }
		]);
		expect(t.sqlite.pragma('foreign_key_check')).toEqual([]);
	});

	it('uses fictional names only', () => {
		const names = [
			...rows('SELECT display_name AS name FROM person'),
			...rows('SELECT name FROM team'),
			...rows('SELECT name FROM venue'),
			...rows('SELECT name FROM competition')
		].map((row) => row.name as string);
		expect(names.length).toBeGreaterThanOrEqual(10);
		for (const name of names) expect(name, name).toMatch(/^(Test|Testland|Exampleland)\b/);
	});

	it('has national and international matches, six of them live and one soft deleted', () => {
		expect(countMatches(t.db, { scope: 'national' })).toBe(4);
		expect(countMatches(t.db, { scope: 'international' })).toBe(2);
		expect(countMatches(t.db)).toBe(6);
		expect(countMatches(t.db, { includeDeleted: true })).toBe(7);
		expect(getMatch(t.db, seed.matches.deleted)).toBeNull();
		expect(
			getMatch(t.db, seed.matches.deleted, { includeDeleted: true })?.deletedAt
		).not.toBeNull();
		expect(listMatches(t.db, { seasonId: seed.seasons.current })).toHaveLength(2);
		expect(listMatches(t.db, { seasonId: seed.seasons.old })).toHaveLength(4);
	});

	it('has partial grades: four, two, one and none', () => {
		const counts = Object.fromEntries(
			Object.entries(seed.matches).map(([key, id]) => [key, listGrades(t.db, id).length])
		);
		expect(counts).toEqual({
			fourGrades: 4,
			twoGrades: 2,
			oneGrade: 1,
			noGrades: 0,
			internationalGraded: 1,
			internationalUngraded: 0,
			deleted: 0 // its grade is hidden together with the match
		});
	});

	it('distinguishes unknown cards (NULL) from zero cards', () => {
		const cards = (id: string) => getMatch(t.db, id)!;
		expect(cards(seed.matches.noGrades)).toMatchObject({
			cardsGreen: null,
			cardsYellow: null,
			cardsRed: null
		});
		expect(cards(seed.matches.oneGrade)).toMatchObject({
			cardsGreen: 0,
			cardsYellow: 0,
			cardsRed: 0
		});
		expect(cards(seed.matches.fourGrades)).toMatchObject({ cardsYellow: 1 });
	});

	it('has one tournament grade for the international tournament', () => {
		expect(rows('SELECT score_10, competition_id, season_id FROM tournament_grade')).toEqual([
			{ score_10: 7.4, competition_id: seed.competitions.masterCup, season_id: seed.seasons.old }
		]);
	});

	it('computes the documented overall grade for every live match', () => {
		for (const [key, expected] of Object.entries(seed.expectedOverall)) {
			const id = seed.matches[key as keyof typeof seed.expectedOverall];
			const actual = matchOverallGrade(t.db, id);
			if (expected === null) expect(actual, key).toBeNull();
			else expect(actual, key).toBeCloseTo(expected, 10);
		}
		expect(Object.keys(seed.expectedOverall)).toHaveLength(6);
	});

	it('hides the soft deleted match and its grade from the statistics read', () => {
		const grades = listGradesForStatistics(t.db);
		expect(grades).toHaveLength(8);
		expect(grades.map((g) => g.matchId)).not.toContain(seed.matches.deleted);
		expect(matchOverallGrade(t.db, seed.matches.deleted)).toBeNull();
		expect(matchOverallGrade(t.db, seed.matches.deleted, { includeDeleted: true })).toBe(3);
	});

	it('wrote a revision for every create, grade and delete', () => {
		const perMatch = Object.fromEntries(
			rows('SELECT match_id, count(*) AS n FROM match_revision GROUP BY match_id').map((r) => [
				r.match_id,
				r.n
			])
		);
		expect(perMatch[seed.matches.fourGrades]).toBe(5); // create + four grades
		expect(perMatch[seed.matches.twoGrades]).toBe(3);
		expect(perMatch[seed.matches.noGrades]).toBe(1);
		expect(perMatch[seed.matches.deleted]).toBe(3); // create + grade + delete
	});

	it('is deterministic: loading it into another fresh database gives the same expectations', () => {
		const other = createTestDb();
		try {
			const again = loadSeed(other.db);
			expect(again.expectedOverall).toEqual(seed.expectedOverall);
			expect(listGradesForStatistics(other.db)).toHaveLength(8);
		} finally {
			other.close();
		}
	});
});
