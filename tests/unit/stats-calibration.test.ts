import { describe, expect, it } from 'vitest';
import { calibrationStats } from '../../src/lib/server/stats/calibration';
import { fact, grades, graded } from '../helpers/stats-facts';

const items = (wedstrijdmanagement: number) => ({ wedstrijdmanagement });
const a = fact({
	grades: [
		graded('self', 8, { formVersion: 'v2_1to5', itemScores: items(4) }),
		graded('coach', 7, { formVersion: 'v1_1to3', itemScores: items(2) })
	]
});
const b = fact({ grades: grades({ self: 6, coach: 8 }) });
// no self grade: no pair
const c = fact({ grades: grades({ coach: 9, partner: 9 }) });

describe('statistic 9: calibration', () => {
	const stats = calibrationStats([a, b, c]);

	it('averages self minus the other over the matches with both', () => {
		// (8 - 7) and (6 - 8): mean -0.5
		expect(stats.rows).toHaveLength(1);
		expect(stats.rows[0].source).toBe('coach');
		expect(stats.rows[0].gap).toEqual({ value: -0.5, n: 2 });
	});

	it('compares items on the 10 scale', () => {
		// only a has items: 4 of 5 = 8 against 2 of 3 = 6.67
		expect(stats.rows[0].items).toHaveLength(1);
		expect(stats.rows[0].items[0].gap.n).toBe(1);
		expect(stats.rows[0].items[0].gap.value).toBeCloseTo(8 - 20 / 3, 10);
	});

	it('covers the matches with a self grade and another', () => {
		expect(stats.coverage).toEqual({ covered: 2, total: 3 });
		expect(calibrationStats([]).rows).toEqual([]);
	});
});
