import { describe, expect, it } from 'vitest';
import { colleagueStats } from '../../src/lib/server/stats/colleagues';
import { fact, grades } from '../helpers/stats-facts';

const anna = { id: 'a', name: 'Anna Proef' };
const bram = { id: 'b', name: 'Bram Test' };

// Anna: m1 (self 8, partner 6 -> 7), m2 (self 9 -> 9), 2 matches
// Bram: m3 without grades or date
// m4: no partner
const facts = [
	fact({ partner: anna, date: '2025-09-01', grades: grades({ self: 8, partner: 6 }) }),
	fact({ partner: anna, date: '2025-11-01', grades: grades({ self: 9 }) }),
	fact({ partner: bram }),
	fact({ grades: grades({ self: 2 }) })
];

describe('colleagueStats', () => {
	it('counts per colleague with both averages and the last time together', () => {
		const { rows, coverage } = colleagueStats(facts);
		// Anna: average (7 + 9) / 2 = 8 (n=2); given by Anna: 6 (n=1)
		expect(rows[0]).toMatchObject({
			name: 'Anna Proef',
			count: 2,
			rank: 1,
			average: { value: 8, n: 2 },
			given: { value: 6, n: 1 },
			lastDate: '2025-11-01',
			lastId: facts[1].id
		});
		expect(rows[1]).toMatchObject({
			name: 'Bram Test',
			count: 1,
			average: { value: null, n: 0 },
			given: { value: null, n: 0 },
			lastDate: null
		});
		expect(coverage).toEqual({ covered: 3, total: 4 });
	});

	it('is empty without partners', () => {
		expect(colleagueStats([fact()]).rows).toEqual([]);
	});
});
