// Competitions: create, edit, archive. All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createCompetition,
	getCompetition,
	setCompetitionArchived,
	updateCompetition
} from '../../src/lib/server/db/competitions';
import { listFilterOptions } from '../../src/lib/server/db/match-list';
import { createMatch } from '../../src/lib/server/db/matches';
import { createSeason } from '../../src/lib/server/db/seasons';
import { findOrCreateCompetition } from '../../src/lib/server/import/entities';
import { suggestions } from '../../src/lib/server/matches/form-data';
import type { CompetitionInput } from '../../src/lib/competition-form';
import { auditActions, manageContext, refusal } from '../helpers/manage';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
let season: string;
let next: string;
beforeEach(() => {
	t = createTestDb();
	season = createSeason(manageContext(t), { label: '2026-2027', start: null, end: null });
	next = createSeason(manageContext(t), { label: '2027-2028', start: null, end: null });
});
afterEach(() => t.close());

const input = (values: Partial<CompetitionInput> = {}): CompetitionInput => ({
	name: 'Heren Proefklasse',
	season,
	scope: 'national',
	discipline: null,
	level: null,
	classGroup: null,
	...values
});
const create = (values: Partial<CompetitionInput> = {}) =>
	createCompetition(manageContext(t), input(values));
const update = (id: string, values: Partial<CompetitionInput> = {}) =>
	updateCompetition(manageContext(t), id, input(values));
const used = (competitionId: string) =>
	createMatch(t.db, { seasonId: season, scope: 'national', competitionId });

describe('competitions', () => {
	it('stores and changes scope, discipline, level and group, with an audit row each time', () => {
		const id = create({ scope: 'other' });
		update(id, { scope: 'district', discipline: 'indoor', level: 'Top', classGroup: 'Heren' });
		expect(getCompetition(t.db, id)).toMatchObject({
			scope: 'district',
			discipline: 'indoor',
			level: 'Top',
			classGroup: 'Heren'
		});
		update(id, { scope: 'district', discipline: 'indoor', level: 'Top', classGroup: 'Heren' });
		expect(auditActions(t).filter((a) => a.startsWith('competition.'))).toEqual([
			'competition.created',
			'competition.updated'
		]);
	});

	it('refuses a second name in the season and a new season once used', () => {
		const id = create();
		expect(refusal(() => create({ name: 'heren  proefklasse', scope: 'district' }))).toBe(
			'name:duplicate_name'
		);
		const other = create({ name: 'Andere klasse' });
		expect(refusal(() => update(other))).toBe('name:duplicate_name');
		update(id, { season: next });
		update(id, { season });
		used(id);
		expect(refusal(() => update(id, { season: next }))).toBe('season:season_used');
		expect(getCompetition(t.db, id)).toMatchObject({ seasonId: season, matches: 1 });
	});

	it('keeps name, season and scope of a tournament', () => {
		const id = findOrCreateCompetition(
			t.db,
			'Proef Cup',
			season,
			'2026-09-14T10:00:00.000Z',
			'international'
		);
		update(id, { name: 'Anders', season: next, classGroup: 'O18' });
		expect(getCompetition(t.db, id)).toMatchObject({
			name: 'Proef Cup',
			seasonId: season,
			scope: 'international',
			classGroup: 'O18'
		});
	});

	it('lets the newest season of a name decide whether it is suggested', () => {
		create();
		const newer = create({ name: 'heren proefklasse', season: next });
		setCompetitionArchived(manageContext(t), newer, true);
		expect(suggestions(t.db).competitions).toEqual([]);
		findOrCreateCompetition(
			t.db,
			'Heren Proefklasse',
			season,
			'2026-09-14T10:00:00.000Z',
			'international'
		);
		expect(suggestions(t.db)).toMatchObject({
			competitions: [],
			tournaments: ['Heren Proefklasse']
		});
		setCompetitionArchived(manageContext(t), newer, false);
		expect(suggestions(t.db).competitions).toHaveLength(1);
	});

	it('hides an archived competition from the form suggestions only, until unarchived', () => {
		const id = create();
		used(id);
		setCompetitionArchived(manageContext(t), id, true);
		setCompetitionArchived(manageContext(t), id, true);
		expect(suggestions(t.db).competitions).toEqual([]);
		expect(listFilterOptions(t.db).competitions).toHaveLength(1);
		expect(getCompetition(t.db, id)).toMatchObject({ archived: true, matches: 1 });
		setCompetitionArchived(manageContext(t), id, false);
		expect(suggestions(t.db).competitions).toEqual(['Heren Proefklasse']);
		expect(auditActions(t).filter((a) => a.includes('archived'))).toEqual([
			'competition.archived',
			'competition.unarchived'
		]);
	});
});
