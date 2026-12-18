// Anonymised seed data for tests: two seasons, national and international matches with partial
// grades, one tournament grade, unknown versus zero cards and one soft-deleted match. Every name
// is fictional ("Test ..."); nothing here comes from the owner's sheet or from RefAssist.
//
// Reference rows (seasons, competitions, teams, venue, persons) are plain inserts. Matches and
// grades go through the repository, so the seed also writes real match_revision rows.

import type { AppDatabase } from '../../src/lib/server/db/client';
import { createMatch, setGrade, softDeleteMatch } from '../../src/lib/server/db/matches';
import {
	competition,
	person,
	season,
	team,
	tournamentGrade,
	venue
} from '../../src/lib/server/db/schema';

const at = { now: () => '2026-09-01T12:00:00.000Z' };
const deletedAt = { now: () => '2026-09-02T12:00:00.000Z' };

export interface Seed {
	seasons: { old: string; current: string };
	partners: { alpha: string; beta: string; gamma: string };
	competitions: { topklasse: string; hoofdklasse: string; masterCup: string };
	/** Match ids by key. */
	matches: {
		/** Four grades: self 8, partner 7, coach 8.4, home team 8. */
		fourGrades: string;
		/** Two grades: partner 6, away team 7.4. */
		twoGrades: string;
		/** One grade (self 8) and cards known to be zero. */
		oneGrade: string;
		/** No grades and unknown (NULL) cards. */
		noGrades: string;
		/** International, one grade (partner 7). */
		internationalGraded: string;
		/** International, no per-match grade: it only has the tournament grade. */
		internationalUngraded: string;
		/** Soft deleted, with a grade that must never reach statistics. */
		deleted: string;
	};
	tournamentGradeId: string;
	/**
	 * Hand-computed overall grade of every live match (the mean of the grades present, null with
	 * none). The tournament grade 7.4 is not part of any match overall.
	 */
	expectedOverall: Record<Exclude<keyof Seed['matches'], 'deleted'>, number | null>;
}

export function loadSeed(db: AppDatabase): Seed {
	const old = db
		.insert(season)
		.values({ label: '2025-2026', startDate: '2025-08-01', endDate: '2026-07-31' })
		.returning()
		.get().id;
	const current = db
		.insert(season)
		.values({ label: '2026-2027', startDate: '2026-08-01', endDate: '2027-07-31' })
		.returning()
		.get().id;

	const [alpha, beta, gamma] = db
		.insert(person)
		.values([
			{ displayName: 'Test Partner Alpha', normalizedName: 'test partner alpha' },
			{ displayName: 'Test Partner Beta', normalizedName: 'test partner beta' },
			{ displayName: 'Test Partner Gamma', normalizedName: 'test partner gamma' }
		])
		.returning()
		.all();

	const [homeTeam, awayTeam] = db
		.insert(team)
		.values([
			{ name: 'Test HC Alpha JO14-1', clubName: 'Test HC Alpha', teamCode: 'JO14-1' },
			{ name: 'Test HC Beta JO14-2', clubName: 'Test HC Beta', teamCode: 'JO14-2' }
		])
		.returning()
		.all();

	const [testland, exampleland] = db
		.insert(team)
		.values([
			{ name: 'Testland Mens O50', country: 'Testland' },
			{ name: 'Exampleland Mens O50', country: 'Exampleland' }
		])
		.returning()
		.all();

	const pitch = db
		.insert(venue)
		.values({ name: 'Test Sportpark', city: 'Testdorp' })
		.returning()
		.get().id;

	const [topklasse, hoofdklasse, masterCup] = db
		.insert(competition)
		.values([
			{
				name: 'Test Jongens O14 - Topklasse',
				scope: 'national',
				discipline: 'outdoor',
				seasonId: old
			},
			{
				name: 'Test Hoofdklasse Heren',
				scope: 'national',
				discipline: 'indoor',
				seasonId: current
			},
			{ name: 'Test Master World Cup', scope: 'international', seasonId: old }
		])
		.returning()
		.all();

	const fourGrades = createMatch(
		db,
		{
			seasonId: old,
			scope: 'national',
			seqInSeason: 1,
			discipline: 'outdoor',
			kickoffAt: '2025-10-04T09:30:00Z',
			competitionId: topklasse.id,
			homeTeamId: homeTeam.id,
			awayTeamId: awayTeam.id,
			venueId: pitch,
			partnerId: alpha.id,
			cardsGreen: 0,
			cardsYellow: 1,
			cardsRed: 0,
			source: 'manual'
		},
		at
	);
	setGrade(
		db,
		fourGrades.id,
		{
			source: 'self',
			score10: 8,
			formVersion: 'v2_1to5',
			itemScores: [4, 4, 4, 4],
			rawTotal: 16,
			rawMax: 20
		},
		at
	);
	setGrade(
		db,
		fourGrades.id,
		{
			source: 'partner',
			score10: 7,
			formVersion: 'v2_1to5',
			itemScores: [3, 4, 4, 3],
			rawTotal: 14,
			rawMax: 20
		},
		at
	);
	setGrade(
		db,
		fourGrades.id,
		{
			source: 'coach',
			score10: 8.4,
			formVersion: 'v2_1to5',
			itemScores: [5, 4, 4, 4, 4],
			rawTotal: 21,
			rawMax: 25
		},
		at
	);
	setGrade(
		db,
		fourGrades.id,
		{ source: 'home_team', score10: 8, formVersion: 'v2_1to5', rawTotal: 12, rawMax: 15 },
		at
	);

	const oneGrade = createMatch(
		db,
		{
			seasonId: old,
			scope: 'national',
			seqInSeason: 2,
			discipline: 'indoor',
			kickoffAt: '2025-12-13T19:45:00+01:00',
			partnerId: beta.id,
			cardsGreen: 0,
			cardsYellow: 0,
			cardsRed: 0
		},
		at
	);
	setGrade(db, oneGrade.id, { source: 'self', score10: 8 }, at);

	const twoGrades = createMatch(
		db,
		{
			seasonId: current,
			scope: 'national',
			seqInSeason: 1,
			discipline: 'indoor',
			competitionId: hoofdklasse.id,
			partnerId: gamma.id,
			cardsGreen: 1,
			cardsYellow: 0,
			cardsRed: 0
		},
		at
	);
	setGrade(db, twoGrades.id, { source: 'partner', score10: 6 }, at);
	setGrade(db, twoGrades.id, { source: 'away_team', score10: 7.4 }, at);

	// Nothing known yet: no grades, unknown cards (NULL, which is not zero), no partner.
	const noGrades = createMatch(db, { seasonId: current, scope: 'national', seqInSeason: 2 }, at);

	const internationalGraded = createMatch(
		db,
		{
			seasonId: old,
			scope: 'international',
			seqInSeason: 1,
			competitionId: masterCup.id,
			category: 'Test Mens O50',
			homeTeamId: testland.id,
			awayTeamId: exampleland.id,
			homeCountry: 'Testland',
			awayCountry: 'Exampleland',
			partnerId: alpha.id,
			cardsGreen: 2,
			cardsYellow: 0,
			cardsRed: 0
		},
		at
	);
	setGrade(db, internationalGraded.id, { source: 'partner', score10: 7 }, at);

	const internationalUngraded = createMatch(
		db,
		{
			seasonId: old,
			scope: 'international',
			seqInSeason: 2,
			competitionId: masterCup.id,
			category: 'Test Mens O50',
			homeCountry: 'Testland',
			awayCountry: 'Exampleland',
			partnerId: beta.id
		},
		at
	);

	// One tournament grade for the whole tournament, not one per match.
	const tournamentGradeId = db
		.insert(tournamentGrade)
		.values({ competitionId: masterCup.id, seasonId: old, score10: 7.4, note: 'Test tournament' })
		.returning()
		.get().id;

	const deleted = createMatch(
		db,
		{ seasonId: old, scope: 'national', seqInSeason: 3, partnerId: gamma.id, cardsRed: 1 },
		at
	);
	setGrade(db, deleted.id, { source: 'self', score10: 3 }, at);
	softDeleteMatch(db, deleted.id, deletedAt);

	return {
		seasons: { old, current },
		partners: { alpha: alpha.id, beta: beta.id, gamma: gamma.id },
		competitions: { topklasse: topklasse.id, hoofdklasse: hoofdklasse.id, masterCup: masterCup.id },
		matches: {
			fourGrades: fourGrades.id,
			twoGrades: twoGrades.id,
			oneGrade: oneGrade.id,
			noGrades: noGrades.id,
			internationalGraded: internationalGraded.id,
			internationalUngraded: internationalUngraded.id,
			deleted: deleted.id
		},
		tournamentGradeId,
		expectedOverall: {
			fourGrades: 7.85, // (8 + 7 + 8.4 + 8) / 4
			twoGrades: 6.7, // (6 + 7.4) / 2
			oneGrade: 8,
			noGrades: null,
			internationalGraded: 7,
			internationalUngraded: null // the tournament grade 7.4 is not a match grade
		}
	};
}
