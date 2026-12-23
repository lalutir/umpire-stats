import { describe, expect, it } from 'vitest';
import { splitCompetition } from '../../src/lib/server/import/competition-split';

const split = (text: string, tournament: string | null = null) => {
	const { competition, round } = splitCompetition(text, tournament);
	return [competition, round];
};

describe('splitCompetition', () => {
	// The table of docs/IMPORT.md, after the pool letter is gone; a league keeps its class prefix.
	it.each([
		['Dames - Silver Cup Dames  Ronde 4', null, 'Silver Cup Dames', 'Ronde 4'],
		['Dames - Gold Cup Dames Halve finales', null, 'Gold Cup Dames', 'Halve finales'],
		['Meisjes O14 - Poulefase', 'NK O14 Poulefase', 'NK Meisjes O14', 'Poulefase'],
		['Heren - 2e klasse', null, 'Heren - 2e klasse', null],
		['Heren - 2e klasse', 'NK O14 Poulefase', 'Heren - 2e klasse', null]
	])('splits %j (tournament %j)', (text, tournament, competition, round) => {
		expect(split(text, tournament)).toEqual([competition, round]);
	});

	it.each([
		['Heren - Silver Cup Heren Ronde 4', 'Silver Cup Heren', 'Ronde 4'],
		['Gold Cup Heren Finale', 'Gold Cup Heren', 'Finale'],
		['Dames - Gold Cup Dames Troostfinale', 'Gold Cup Dames', 'Troostfinale'],
		['Dames - Gold Cup Dames Kwart finales', 'Gold Cup Dames', 'Kwart finales'],
		['Heren - Silver Cup Heren Achtste finale', 'Silver Cup Heren', 'Achtste finale']
	])('reads the round of %j', (text, competition, round) => {
		expect(split(text)).toEqual([competition, round]);
	});

	it.each([
		'Meisjes O14 - Poulefase',
		'Heren - Silver Cup Heren',
		'Gold Cup Heren Play-offs',
		'Jongens O14 - Topklasse'
	])('leaves %j whole', (text) => {
		expect(split(text)).toEqual([text, null]);
	});

	it('keeps the text as printed, with single spaces, as the class label', () => {
		expect(splitCompetition('Dames - Silver Cup Dames  Ronde 4', null).classLabel).toBe(
			'Dames - Silver Cup Dames Ronde 4'
		);
	});
});
