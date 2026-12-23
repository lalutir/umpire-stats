import { describe, expect, it } from 'vitest';
import { rematchStats } from '../../src/lib/server/stats/rematches';
import { fact, team } from '../helpers/stats-facts';

const a = team('Alfa H1');
const b = team('Beta H1');
const c = team('Gamma H1');
const facts = [
	fact({ home: a, away: b }),
	fact({ home: b, away: a }),
	fact({ home: a, away: c }),
	fact({ home: c }),
	fact()
];

describe('statistic 17: teams meeting again', () => {
	it('lists teams umpired three times and pairs seen twice in either order', () => {
		const stats = rematchStats(facts);
		// Alfa 3, Gamma 2, Beta 2
		expect(stats.teams.map((row) => [row.name, row.count])).toEqual([['Alfa H1', 3]]);
		expect(stats.pairs.map((row) => [row.first, row.second, row.count])).toEqual([
			['team:Alfa H1', 'team:Beta H1', 2]
		]);
		expect(stats.teamCoverage).toEqual({ covered: 4, total: 5 });
		expect(stats.pairCoverage).toEqual({ covered: 3, total: 5 });
		expect(rematchStats([]).pairs).toEqual([]);
	});
});
