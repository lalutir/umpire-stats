import { describe, expect, it } from 'vitest';
import { progressionStats } from '../../src/lib/server/stats/progression';
import { fact, grades } from '../helpers/stats-facts';

const top = 'Jongens O14 - Topklasse';
const facts = [
	fact({ id: 'b', date: '2025-10-01', competitionName: top, grades: grades({ self: 9 }) }),
	fact({ id: 'a', date: '2025-09-01', competitionName: top, grades: grades({ self: 7 }) }),
	fact({ id: 'c', seasonId: 's2', season: '2026-2027', competitionName: top }),
	fact({ id: 'd', competitionName: 'Heren - Overgangsklasse' })
];

describe('statistic 10: level progression', () => {
	const stats = progressionStats(facts);

	it('gives the first dated match, the count and the average per class level', () => {
		expect(stats.rows.map((row) => [row.group, row.label, row.count, row.firstId])).toEqual([
			['O14', 'Topklasse', 3, 'a'],
			['Heren', 'Overgangsklasse', 1, null]
		]);
		// (7 + 9) / 2
		expect(stats.rows[0].average).toEqual({ value: 8, n: 2 });
		expect(stats.rows[1].average).toEqual({ value: null, n: 0 });
	});

	it('counts per season, newest first', () => {
		expect(stats.seasons.map((row) => [row.season, row.group, row.count])).toEqual([
			['2026-2027', 'O14', 1],
			['2025-2026', 'O14', 2],
			['2025-2026', 'Heren', 1]
		]);
		expect(stats.coverage).toEqual({ covered: 4, total: 4 });
		expect(progressionStats([]).rows).toEqual([]);
	});
});
