import { describe, expect, it } from 'vitest';
import { competitionStats } from '../../src/lib/server/stats/competitions';
import { fact } from '../helpers/stats-facts';

// m1, m2: Jongens O14 - Topklasse (spelled twice differently)
// m3: class label only: Meisjes O14 - Topklasse
// m4: the competition wins over an old class label: Heren Hoofdklasse
// m5: nothing
const facts = [
	fact({ competitionName: 'Jongens O14 - Topklasse' }),
	fact({ competitionName: 'jongens o14 - topklasse' }),
	fact({ classLabel: 'Meisjes O14 - Topklasse' }),
	fact({ competitionName: 'Heren Hoofdklasse', classLabel: 'Dames 1e klasse' }),
	fact()
];

describe('competitionStats', () => {
	it('counts per competition, group and level, with unknown rows', () => {
		const result = competitionStats(facts);
		expect(result.competitions.map((r) => [r.label, r.count, r.rank, r.tied])).toEqual([
			['Jongens O14 - Topklasse', 2, 1, false],
			['Heren Hoofdklasse', 1, 2, true],
			['Meisjes O14 - Topklasse', 1, 2, true],
			['unknown', 1, 2, true]
		]);
		// O14: m1, m2, m3; Heren: m4; unknown: m5
		expect(result.groups.map((r) => [r.key, r.count])).toEqual([
			['O14', 3],
			['Heren', 1],
			['unknown', 1]
		]);
		// Topklasse: m1, m2, m3; m4 and m5 have no ' - '
		expect(result.levels.map((r) => [r.label, r.count])).toEqual([
			['Topklasse', 3],
			['unknown', 2]
		]);
		expect(result.coverage).toEqual({ covered: 4, total: 5 });
	});

	it('is empty without matches', () => {
		expect(competitionStats([]).competitions).toEqual([]);
	});
});
