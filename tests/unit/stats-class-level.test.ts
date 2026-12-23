import { describe, expect, it } from 'vitest';
import { classGroup, compareClassGroups, levelLabel } from '../../src/lib/server/stats/class-level';
import { fact } from '../helpers/stats-facts';

describe('classGroup', () => {
	it.each([
		['Jongens O14 - Topklasse', 'O14'],
		['Meisjes MO16 - 1e klasse', 'O16'],
		['JO8', 'O8'],
		['Girls U21', 'O21'],
		['Heren Hoofdklasse', 'Heren'],
		['Dames - Promotieklasse', 'Dames'],
		['Women', 'Dames'],
		['Womens IMC', 'Dames'],
		['Womens IMC O45', 'Master'],
		['Mens O50', 'Master'],
		['Ladies O35+', 'Master'],
		['Veteranen', 'Master'],
		['Overgangsklasse', 'unknown'],
		['Trimhockey', 'unknown']
	])('reads %s as %s', (label, group) => {
		expect(classGroup(fact({ competitionName: label }))).toBe(group);
		expect(classGroup(fact({ classLabel: label }))).toBe(group);
	});

	it('takes the international category before the tournament name', () => {
		const match = fact({
			scope: 'international',
			competitionName: 'Men and more tournament',
			category: 'Ladies U18'
		});
		expect(classGroup(match)).toBe('O18');
	});

	it('takes the competition before the category nationally, and falls back to it', () => {
		expect(classGroup(fact({ competitionName: 'Heren', category: 'Ladies' }))).toBe('Heren');
		expect(classGroup(fact({ competitionName: 'Bekerduel', category: 'Ladies' }))).toBe('Dames');
	});

	it('reads the level after the first dash', () => {
		expect(levelLabel(fact({ competitionName: 'Jongens O14 - Topklasse' }))).toBe('Topklasse');
		expect(levelLabel(fact({ competitionName: 'Heren Hoofdklasse' }))).toBeNull();
	});

	it('orders youth by age before the adult groups and unknown last', () => {
		const groups = ['unknown', 'Dames', 'O16', 'Master', 'O8', 'Heren'];
		expect(groups.sort(compareClassGroups)).toEqual([
			'O8',
			'O16',
			'Heren',
			'Dames',
			'Master',
			'unknown'
		]);
	});
});
