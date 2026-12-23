import { describe, expect, it } from 'vitest';
import { coachStats } from '../../src/lib/server/stats/coaches';
import { fact, graded, grades } from '../helpers/stats-facts';

const facts = [
	fact({ grades: [graded('coach', 8, { author: 'Carla Proef' }), graded('self', 9)] }),
	fact({ grades: [graded('coach', 6, { author: 'carla  proef' })] }),
	fact({ grades: [graded('coach', 7), graded('self', 6)] }),
	fact({ grades: grades({ self: 8 }) })
];

describe('statistic 18: coaches', () => {
	it('groups by name, with the grade given and the gap with the self grade', () => {
		const stats = coachStats(facts);
		expect(stats.rows.map((row) => [row.key, row.count])).toEqual([
			['carla proef', 2],
			['unknown', 1]
		]);
		// (8 + 6) / 2; only the first has a self grade: 9 - 8
		expect(stats.rows[0].average).toEqual({ value: 7, n: 2 });
		expect(stats.rows[0].gap).toEqual({ value: 1, n: 1 });
		expect(stats.rows[1].gap).toEqual({ value: -1, n: 1 });
		expect(stats.coverage).toEqual({ covered: 3, total: 4 });
		expect(coachStats([]).rows).toEqual([]);
	});
});
