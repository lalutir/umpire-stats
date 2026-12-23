// Seasons: create, change the dates, roll competitions over. All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCompetition, setCompetitionArchived } from '../../src/lib/server/db/competitions';
import {
	createSeason,
	listSeasons,
	rolloverSeason,
	updateSeasonDates
} from '../../src/lib/server/db/seasons';
import { findOrCreateCompetition } from '../../src/lib/server/import/entities';
import { all, auditActions, manageContext, refusal } from '../helpers/manage';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
});
afterEach(() => t.close());

const season = (label: string) => createSeason(manageContext(t), { label, start: null, end: null });

const competition = (seasonId: string, name: string) =>
	createCompetition(manageContext(t), {
		name,
		season: seasonId,
		scope: 'district',
		discipline: 'indoor',
		level: 'Topklasse',
		classGroup: 'O16'
	});

const competitions = (seasonId: string) =>
	all(
		t,
		`SELECT name, scope, discipline, level, class_group, archived_at FROM competition
		 WHERE season_id = ? ORDER BY name`,
		seasonId
	);

describe('seasons', () => {
	it('runs from 1 August to 31 July unless other dates are given', () => {
		const id = season('2026-2027');
		expect(listSeasons(t.db)).toMatchObject([
			{ startDate: '2026-08-01', endDate: '2027-07-31', competitions: 0 }
		]);
		updateSeasonDates(manageContext(t), { id, start: '2026-09-01', end: null });
		expect(listSeasons(t.db)[0]).toMatchObject({
			startDate: '2026-09-01',
			endDate: '2027-07-31'
		});
		// The stored dates again: nothing written.
		updateSeasonDates(manageContext(t), { id, start: '2026-09-01', end: null });
		expect(auditActions(t)).toEqual(['season.created', 'season.updated']);
	});

	it('refuses a second season of the same label and dates in the wrong order', () => {
		const id = season('2026-2027');
		expect(refusal(() => season('2026-2027'))).toBe('label:season_exists');
		expect(
			refusal(() => updateSeasonDates(manageContext(t), { id, start: '2027-09-01', end: null }))
		).toBe('end:dates_order');
		expect(listSeasons(t.db)).toHaveLength(1);
	});
});

describe('rollover', () => {
	it('copies the live, not archived, local competitions once and leaves the source alone', () => {
		const from = season('2026-2027');
		competition(from, 'Proefklasse A');
		setCompetitionArchived(manageContext(t), competition(from, 'Oude klasse'), true);
		findOrCreateCompetition(t.db, 'Proef Cup', from, '2026-09-14T10:00:00.000Z', 'international');
		const before = competitions(from);

		const first = rolloverSeason(manageContext(t), { from, to: '2027-2028' });
		expect(first.created).toBe(1);
		expect(competitions(first.seasonId)).toEqual([
			{
				name: 'Proefklasse A',
				scope: 'district',
				discipline: 'indoor',
				level: 'Topklasse',
				class_group: 'O16',
				archived_at: null
			}
		]);
		expect(rolloverSeason(manageContext(t), { from, to: '2027-2028' }).created).toBe(0);
		expect(competitions(first.seasonId)).toHaveLength(1);
		expect(competitions(from)).toEqual(before);
		expect(auditActions(t).filter((action) => action === 'season.rollover')).toHaveLength(2);
	});

	it('leaves a soft deleted competition behind', () => {
		const from = season('2026-2027');
		const gone = competition(from, 'Verwijderde klasse');
		t.sqlite.prepare('UPDATE competition SET deleted_at = updated_at WHERE id = ?').run(gone);
		expect(rolloverSeason(manageContext(t), { from, to: '2027-2028' }).created).toBe(0);
	});

	it('skips a name the target already has, in any local scope', () => {
		const from = season('2026-2027');
		const to = season('2027-2028');
		competition(from, 'Proefklasse A');
		findOrCreateCompetition(t.db, 'proefklasse a', to, '2026-09-14T10:00:00.000Z');
		expect(rolloverSeason(manageContext(t), { from, to: '2027-2028' }).created).toBe(0);
	});

	it('refuses to roll a season into itself', () => {
		const from = season('2026-2027');
		expect(refusal(() => rolloverSeason(manageContext(t), { from, to: '2026-2027' }))).toBe(
			'to:season_same'
		);
	});
});
