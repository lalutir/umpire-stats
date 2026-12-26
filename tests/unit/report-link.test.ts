import { describe, expect, it } from 'vitest';
import {
	classOf,
	sameCountry,
	scoreOf,
	sidesSwapped,
	suggestMatch
} from '../../src/lib/server/import/report/link';
import type { Assignment, MatchChoice } from '../../src/lib/server/import/report/types';

const assignment = (competition: string, matchText: string): Assignment => {
	const [, home, away] = /^(\w+) v (\w+)/.exec(matchText)!;
	return {
		competition,
		matchText,
		home,
		away,
		date: '2019-07-19',
		time: '12:00',
		result: null,
		role: 'U1'
	};
};

const choice = (matchId: string, home: string, away: string, category: string | null) =>
	({
		matchId,
		homeCountry: home,
		awayCountry: away,
		category,
		competition: 'Masters',
		season: '2018-2019',
		date: null
	}) satisfies MatchChoice;

describe('sameCountry', () => {
	it.each([
		['GER', 'Germany', true],
		['NZL', 'New Zealand', true],
		['CAN', 'Canada ', true],
		['NZLP', 'New Zealand', true],
		['BELB', 'Belgium', true],
		['SCO', 'sco', true],
		['FRA', 'Sweden', false],
		['XXX', 'France', false],
		['FRA', null, false]
	])('%s and %s: %s', (code, name, expected) => {
		expect(sameCountry(code, name)).toBe(expected);
	});
});

describe('classOf', () => {
	it.each([
		['O50 Womens GER v FRA (W50)', { age: 50, gender: 'w', imc: false }],
		['O45 Mens BEL v ITA (45M Pool C)', { age: 45, gender: 'm', imc: false }],
		['O50 Womens NZLP v CAN IMC (WIMC50)', { age: 50, gender: 'w', imc: true }],
		['Womens IMC O45', { age: 45, gender: 'w', imc: true }],
		['Mixed', { age: null, gender: null, imc: false }]
	])('%s', (text, expected) => {
		expect(classOf(text)).toEqual(expected);
	});
});

describe('suggestMatch', () => {
	const matches = [
		choice('w50', 'New Zealand', 'Canada', 'Womens IMC O50'),
		choice('w45', 'New Zealand', 'Canada', 'Womens IMC O45'),
		choice('m50', 'Ireland', 'Scotland', 'Mens O50'),
		choice('m45', 'Scotland', 'Ireland', 'Mens O45')
	];

	it('tells two matches of the same countries apart by age group', () => {
		expect(suggestMatch(assignment('O45 Womens', 'NZLP v CAN IMC (WIMC45)'), matches)).toBe('w45');
		expect(suggestMatch(assignment('O50 Womens', 'NZLP v CAN IMC (WIMC50)'), matches)).toBe('w50');
		expect(suggestMatch(assignment('O45 Mens', 'IRL v SCO'), matches)).toBe('m45');
	});

	it('proposes nothing when two could be it, or none', () => {
		const open = matches.map((match) => ({ ...match, category: null }));
		expect(suggestMatch(assignment('O45 Mens', 'IRL v SCO'), open)).toBeNull();
		expect(suggestMatch(assignment('O45 Mens', 'GER v FRA'), matches)).toBeNull();
	});

	it('knows when the sheet lists the countries the other way round', () => {
		expect(sidesSwapped(assignment('O45 Mens', 'IRL v SCO'), matches[2])).toBe(false);
		expect(sidesSwapped(assignment('O45 Mens', 'IRL v SCO'), matches[3])).toBe(true);
		expect(sidesSwapped(assignment('O45 Mens', 'GER v FRA'), matches[3])).toBeNull();
	});
});

describe('scoreOf', () => {
	it.each([
		['4 - 1', [4, 1]],
		['2 - 2 (3 - 1 SO)', [2, 2]],
		['0-15', [0, 15]],
		['w/o', null],
		[null, null]
	])('%s', (result, expected) => {
		expect(scoreOf(result)).toEqual(expected);
	});
});
