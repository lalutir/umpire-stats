import { describe, expect, it } from 'vitest';
import {
	drillSearch,
	parseDrill,
	parseStatsFilter,
	statsSearch,
	type Drill,
	type StatsFilter
} from '../../src/lib/stats-query';
import { uuidv7 } from '../../src/lib/uuid';

const params = (query: string) => new URLSearchParams(query);
const season = uuidv7();

describe('parseStatsFilter', () => {
	it('round-trips every filter', () => {
		const filter: StatsFilter = {
			season,
			discipline: 'indoor',
			scope: 'international',
			class: 'O16',
			from: '2025-08-01',
			to: '2026-07-31'
		};
		expect(parseStatsFilter(params(statsSearch(filter)))).toEqual(filter);
		expect(statsSearch(filter, { club: true })).toContain('club=1');
	});

	it('drops what means nothing', () => {
		expect(
			parseStatsFilter(
				params(
					'season=x&discipline=all&scope=regional&class=O99x&from=2025-02-30&to=morgen&unknown=1'
				)
			)
		).toEqual({});
		expect(parseStatsFilter(params('season=&discipline=&scope=all&class=&from=&to='))).toEqual({});
	});
});

describe('parseStatsFilter: scope', () => {
	it.each(['national', 'district', 'other', 'international'])('accepts %s', (scope) => {
		expect(parseStatsFilter(params(`scope=${scope}`))).toEqual({ scope });
	});
});

describe('parseDrill', () => {
	it('round-trips every drill key', () => {
		const drill: Drill = {
			dseason: season,
			dclass: 'unknown',
			ddiscipline: 'unknown',
			team: 'c:nederland',
			side: 'away',
			club: 'hc proef',
			score: '4-6',
			norm: '6-4',
			has: 'shootout',
			cards: 'none',
			maxcards: 0,
			source: 'coach',
			comp: 'jongens o14 - topklasse',
			level: 'topklasse',
			partner: uuidv7(),
			tseason: season,
			tcomp: 'euro cup'
		};
		const search = drillSearch({ scope: 'national' }, drill);
		expect(params(search).get('stat')).toBe('1');
		expect(parseDrill(params(search))).toEqual(drill);
		expect(parseStatsFilter(params(search))).toEqual({ scope: 'national' });
	});

	it('drops invalid values', () => {
		expect(
			parseDrill(
				params(
					`side=both&score=a-b&norm=1&has=x&cards=blue&maxcards=-1&source=x&partner=1&team=${'x'.repeat(300)}`
				)
			)
		).toEqual({});
	});
});

describe('parseDrill: the keys of statistics 7 to 21', () => {
	const drill: Drill = {
		dscope: 'international',
		item: 'algeheel_beeld',
		pair: 'away_team',
		result: 'drawn',
		diff: 0,
		outcome: 'draw',
		month: '2025-12',
		day: '2025-12-07',
		days: 'multi',
		weekday: 7,
		hour: 0,
		venue: 'sportcentrum',
		hall: 'hal x2',
		vs1: 'c:belgie',
		vs2: 'c:nederland',
		coach: 'carla proef',
		cat: 'unknown',
		missing: 'colleague',
		nq: 'positie & "fluit"',
		nsrc: 'home_team',
		overall: '7.8500',
		rfrom: `2025-09-01~${uuidv7()}`,
		rto: `2025-09-30~${uuidv7()}`
	};

	it('round-trips every key', () => {
		expect(parseDrill(params(drillSearch({}, drill)))).toEqual(drill);
		for (const has of [
			'items',
			'date',
			'trend',
			'kickoff',
			'venue',
			'note',
			'bothteams'
		] as const) {
			expect(parseDrill(params(drillSearch({}, { has })))).toEqual({ has });
		}
	});

	it('drops invalid values', () => {
		expect(
			parseDrill(
				params(
					'dscope=x&item=x&pair=self&result=x&diff=-1&outcome=x&month=2025-13&day=2025-02-30' +
						'&days=1&weekday=8&hour=24&missing=x&nsrc=other&overall=8&rfrom=2025-09-01&rto=x~y'
				)
			)
		).toEqual({});
	});
});
