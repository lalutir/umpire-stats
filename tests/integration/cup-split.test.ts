// Moving the cup matches of earlier PDF imports to one competition per season, with the round on
// the match. Names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyCupSplit, listCupSplitGroups } from '../../src/lib/server/db/cup-split';
import { createMatch, softDeleteMatch } from '../../src/lib/server/db/matches';
import { ManageError, type ManageContext } from '../../src/lib/server/db/seasons';
import { findOrCreateCompetition, findOrCreateSeason } from '../../src/lib/server/import/entities';
import { createTestDb, type TestDb } from '../helpers/test-db';

const NOW = '2026-09-14T10:00:00.000Z';
const options = { now: () => NOW };

let t: TestDb;
let context: ManageContext;
let cup: string;
let phase: string;
beforeEach(() => {
	t = createTestDb();
	context = { db: t.db, now: () => new Date(NOW), userId: null };
	const seasonId = findOrCreateSeason(t.db, '2026-2027', NOW);
	const competition = (name: string) => findOrCreateCompetition(t.db, name, seasonId, NOW);
	cup = competition('Heren - Silver Cup Heren Ronde 4');
	phase = competition('Meisjes O14 - Poulefase');
	competition('Heren - 2e klasse');
	const add = (competitionId: string, externalId: string) =>
		createMatch(
			t.db,
			{ seasonId, scope: 'national', competitionId, source: 'refassist_pdf', externalId },
			options
		);
	add(cup, 'a');
	softDeleteMatch(t.db, add(cup, 'b').id, options);
	add(phase, 'c');
});
afterEach(() => t.close());

const rows = (sql: string) => t.sqlite.prepare(sql).all() as Record<string, unknown>[];
const move = (expected: number) => ({
	competitionId: cup,
	name: 'Silver Cup Heren',
	round: 'Ronde 4',
	expected
});

describe('cup split', () => {
	it('previews the groups, with a suggestion only where the name says the round', () => {
		expect(listCupSplitGroups(t.db)).toMatchObject([
			{
				name: 'Heren - Silver Cup Heren Ronde 4',
				count: 2,
				suggestion: { competition: 'Silver Cup Heren', round: 'Ronde 4' }
			},
			{ name: 'Meisjes O14 - Poulefase', count: 1, suggestion: null }
		]);
		expect(rows('SELECT * FROM match_revision')).toHaveLength(4);
	});

	it('moves every match with a revision, deleted ones included, and archives the old one', () => {
		expect(applyCupSplit(context, [move(2)])).toBe(2);
		expect(
			rows(
				`SELECT c.name, m.round FROM match m JOIN competition c ON c.id = m.competition_id
				 WHERE m.external_id IN ('a', 'b')`
			)
		).toEqual([
			{ name: 'Silver Cup Heren', round: 'Ronde 4' },
			{ name: 'Silver Cup Heren', round: 'Ronde 4' }
		]);
		expect(rows('SELECT * FROM match_revision')).toHaveLength(6);
		expect(rows(`SELECT archived_at FROM competition WHERE id = '${cup}'`)).toEqual([
			{ archived_at: NOW }
		]);
		expect(
			rows("SELECT action FROM audit_log WHERE action = 'match.competition_split'")
		).toHaveLength(1);
		expect(listCupSplitGroups(t.db).map((group) => group.competitionId)).toEqual([phase]);
	});

	it('refuses when the number of matches differs from what was shown', () => {
		expect(() => applyCupSplit(context, [move(1)])).toThrow(ManageError);
		expect(rows('SELECT * FROM match_revision')).toHaveLength(4);
		expect(rows("SELECT * FROM competition WHERE name = 'Silver Cup Heren'")).toEqual([]);
	});
});
