import { describe, expect, it } from 'vitest';
import { trendStats } from '../../src/lib/server/stats/trend';
import { fact, graded } from '../helpers/stats-facts';

const self = (id: string, date: string | null, score: number, formVersion: 'v1_1to3' | 'v2_1to5') =>
	fact({ id, date, grades: [graded('self', score, { formVersion })] });

// Passed out of order on purpose.
const facts = [
	self('b', '2025-09-08', 7, 'v1_1to3'),
	self('a', '2025-09-01', 6, 'v1_1to3'),
	self('c', '2025-09-15', 8, 'v2_1to5'),
	self('d', '2025-09-22', 9, 'v2_1to5'),
	self('e', '2025-09-29', 10, 'v2_1to5'),
	self('f', '2025-10-06', 4, 'v2_1to5'),
	self('g', null, 1, 'v2_1to5'),
	fact({ id: 'h', date: '2025-10-13' })
];

describe('statistic 8: grade trend', () => {
	const stats = trendStats(facts);
	const series = stats.series[0];

	it('orders by date and averages the last five', () => {
		expect(stats.series.map((entry) => entry.source)).toEqual(['self']);
		expect(series.points.map((point) => point.matchId)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
		// a: 6; b: (6+7)/2; c: 21/3; d: 30/4; e: 40/5; f: (7+8+9+10+4)/5 = 7.6
		expect(series.points.map((point) => point.rolling)).toEqual([6, 6.5, 7, 7.5, 8, 7.6]);
		// 44 / 6
		expect(series.seasons[0].average).toEqual({ value: 44 / 6, n: 6 });
	});

	it('marks the first 1 to 5 form after a 1 to 3 form', () => {
		expect(series.change).toEqual({ matchId: 'c', date: '2025-09-15' });
	});

	it('has no marker when only one scale occurs', () => {
		expect(trendStats(facts.slice(2)).series[0].change).toBeNull();
		expect(trendStats(facts.slice(0, 2)).series[0].change).toBeNull();
	});

	it('reports undated and ungraded matches through the coverage', () => {
		expect(stats.coverage).toEqual({ covered: 6, total: 8 });
		expect(trendStats([]).series).toEqual([]);
	});
});
