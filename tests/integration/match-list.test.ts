// The match overview query: the query string, every filter and sort, and that soft deleted matches
// stay out of the list and of the reads statistics use. All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	countCardsMissing,
	countMatches,
	listCardsMissing
} from '../../src/lib/server/db/match-queries';
import { listGradesForStatistics, matchOverallGrade } from '../../src/lib/server/db/match-queries';
import {
	listFilterOptions,
	listMatchOverview,
	parseListQuery,
	type ListQuery
} from '../../src/lib/server/db/match-list';
import {
	createMatch,
	restoreMatch,
	setGrade,
	softDeleteMatch
} from '../../src/lib/server/db/matches';
import { uuidv7 } from '../../src/lib/uuid';
import { createTestDb, rawInsert, type TestDb } from '../helpers/test-db';

let t: TestDb;
let ids: Record<'first' | 'second' | 'third', string>;
let refs: Record<string, string>;

beforeEach(() => {
	t = createTestDb();
	const s = t.sqlite;
	const season1 = rawInsert(s, 'season', { label: '2025-2026' });
	const season2 = rawInsert(s, 'season', { label: '2026-2027' });
	const league1 = rawInsert(s, 'competition', {
		name: 'Proefklasse',
		scope: 'district',
		season_id: season1
	});
	const league2 = rawInsert(s, 'competition', {
		name: 'proefklasse',
		scope: 'district',
		season_id: season2
	});
	const alpha = rawInsert(s, 'team', { name: 'HC Alfa H1' });
	const beta = rawInsert(s, 'team', { name: 'HC Beta H1' });
	const hall = rawInsert(s, 'venue', { name: 'Proefhal' });
	const anna = rawInsert(s, 'person', {
		display_name: 'Anna Proef',
		normalized_name: 'anna proef'
	});
	const bram = rawInsert(s, 'person', { display_name: 'Bram Test', normalized_name: 'bram test' });
	refs = { season1, season2, alpha, beta, hall, anna, bram };
	ids = {
		first: createMatch(t.db, {
			seasonId: season1,
			scope: 'national',
			matchDate: '2025-09-13',
			competitionId: league1,
			homeTeamId: alpha,
			partnerId: bram,
			discipline: 'outdoor',
			status: 'played'
		}).id,
		second: createMatch(t.db, {
			seasonId: season2,
			scope: 'national',
			matchDate: '2026-12-05',
			competitionId: league2,
			awayTeamId: alpha,
			homeTeamId: beta,
			partnerId: anna,
			venueId: hall,
			discipline: 'indoor',
			role: 'reserve',
			status: 'scheduled'
		}).id,
		// Nothing known but the season and scope.
		third: createMatch(t.db, { seasonId: season2, scope: 'international', status: 'cancelled' }).id
	};
});
afterEach(() => t.close());

const list = (params: string) =>
	listMatchOverview(t.db, parseListQuery(new URLSearchParams(params))).map((item) => item.id);

describe('parseListQuery', () => {
	it('drops what means nothing and picks the direction that fits the sort', () => {
		const query = parseListQuery(
			new URLSearchParams(
				'season=x&team=&discipline=beach&scope=nope&role=a&status=b&sort=fee&dir=up&deleted=yes&competition=%20'
			)
		);
		expect(JSON.parse(JSON.stringify(query))).toEqual({
			deleted: false,
			sort: 'date',
			dir: 'desc'
		} satisfies ListQuery);
		expect(parseListQuery(new URLSearchParams('sort=partner')).dir).toBe('asc');
	});
});

describe('listMatchOverview', () => {
	it('lists every live match, newest first and undated last', () => {
		expect(list('')).toEqual([ids.second, ids.first, ids.third]);
		expect(list('season=junk&status=junk')).toEqual(list(''));
	});

	it('narrows by each filter, and filters combine', () => {
		const { second, first, third } = ids;
		expect(list(`season=${refs.season2}`)).toEqual([second, third]);
		expect(list('discipline=outdoor')).toEqual([first]);
		// One name, two seasons.
		expect(list('competition=Proefklasse')).toEqual([second, first]);
		expect(list('competition=Onbekend')).toEqual([]);
		// The competition's scope, else the match's own.
		expect(list('scope=district')).toEqual([second, first]);
		expect(list('scope=international')).toEqual([third]);
		expect(list('scope=national')).toEqual([]);
		expect(list(`team=${refs.alpha}`)).toEqual([second, first]);
		expect(list(`team=${refs.beta}`)).toEqual([second]);
		expect(list(`venue=${refs.hall}`)).toEqual([second]);
		expect(list(`partner=${refs.bram}`)).toEqual([first]);
		expect(list('role=reserve')).toEqual([second]);
		expect(list('status=cancelled')).toEqual([third]);
		expect(list(`team=${refs.alpha}&discipline=indoor&status=scheduled`)).toEqual([second]);
		expect(list(`team=${refs.alpha}&status=cancelled`)).toEqual([]);
		expect(list(`partner=${uuidv7()}`)).toEqual([]);
	});

	it('sorts both ways, with unknown values last', () => {
		const { first, second, third } = ids;
		expect(list('sort=date&dir=asc')).toEqual([first, second, third]);
		expect(list('sort=season&dir=asc')).toEqual([first, second, third]);
		expect(list('sort=season&dir=desc')).toEqual([second, third, first]);
		expect(list('sort=partner&dir=asc')).toEqual([second, first, third]);
		expect(list('sort=partner&dir=desc')).toEqual([first, second, third]);
		expect(list('sort=competition&dir=asc')).toEqual([second, first, third]);
		expect(list('sort=competition&dir=desc')).toEqual([second, first, third]);
		expect(list('sort=status&dir=asc')).toEqual([second, first, third]);
		expect(list('sort=status&dir=desc')).toEqual([third, first, second]);
	});

	it('sorts by competition name in both directions', () => {
		const competitionId = rawInsert(t.sqlite, 'competition', {
			name: 'Aspirantenklasse',
			scope: 'district',
			season_id: refs.season2
		});
		const early = createMatch(t.db, {
			seasonId: refs.season2,
			scope: 'national',
			matchDate: '2024-01-06',
			competitionId
		}).id;
		const { first, second, third } = ids;
		expect(list('sort=competition&dir=asc')).toEqual([early, second, first, third]);
		expect(list('sort=competition&dir=desc')).toEqual([second, first, early, third]);
	});

	it('offers one choice per competition name', () => {
		const options = listFilterOptions(t.db);
		expect(options.competitions).toHaveLength(1);
		expect(options.seasons.map((option) => option.label)).toEqual(['2026-2027', '2025-2026']);
		expect(options.partners.map((option) => option.label)).toEqual(['Anna Proef', 'Bram Test']);
	});
});

describe('a soft deleted match', () => {
	it('is in no default list or statistics read, only under "deleted", and comes back', () => {
		setGrade(t.db, ids.first, { source: 'self', score10: 8 });
		const before = {
			count: countMatches(t.db),
			missing: countCardsMissing(t.db),
			grades: listGradesForStatistics(t.db).length
		};
		expect(before).toEqual({ count: 3, missing: 1, grades: 1 });

		softDeleteMatch(t.db, ids.first);
		expect(list('')).toEqual([ids.second, ids.third]);
		expect(list('deleted=1')).toEqual([ids.first]);
		expect(listGradesForStatistics(t.db)).toEqual([]);
		expect(matchOverallGrade(t.db, ids.first)).toBeNull();
		expect(countMatches(t.db)).toBe(2);
		expect(countCardsMissing(t.db)).toBe(0);
		expect(listCardsMissing(t.db)).toEqual([]);
		expect(t.sqlite.prepare('SELECT count(*) n FROM match').get()).toEqual({ n: 3 });
		expect(t.sqlite.prepare('SELECT count(*) n FROM match_grade').get()).toEqual({ n: 1 });

		restoreMatch(t.db, ids.first);
		expect(list('deleted=1')).toEqual([]);
		expect(countMatches(t.db)).toBe(3);
		expect(listGradesForStatistics(t.db)).toHaveLength(1);
	});
});
