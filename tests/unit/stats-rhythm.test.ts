import { describe, expect, it } from 'vitest';
import { rhythmStats } from '../../src/lib/server/stats/rhythm';
import { fact } from '../helpers/stats-facts';

// 2025-09-06 is a Saturday. 12:00 UTC is 14:00 in Amsterdam in summer and 13:00 in winter.
const facts = [
	fact({ id: 'a', date: '2025-09-06', kickoffAt: '2025-09-06T12:00:00Z', discipline: 'outdoor' }),
	fact({ id: 'b', date: '2025-09-06', discipline: 'outdoor' }),
	fact({ id: 'c', date: '2025-12-07', kickoffAt: '2025-12-07T12:00:00Z', discipline: 'indoor' }),
	fact({ id: 'd' })
];

describe('statistic 16: load and rhythm', () => {
	const stats = rhythmStats(facts);

	it('counts per month and per season and discipline', () => {
		expect(stats.months).toEqual([
			{ month: '2025-09', count: 2 },
			{ month: '2025-12', count: 1 }
		]);
		expect(stats.seasons).toEqual([
			{ key: 's1', label: '2025-2026', count: 4, outdoor: 2, indoor: 1, unknown: 1 }
		]);
	});

	it('finds the busiest day and the days with more than one match', () => {
		expect(stats.busiest).toEqual({ count: 2, days: ['2025-09-06'] });
		expect(stats.multi).toEqual({ days: 1, matches: 2 });
	});

	it('takes weekdays from the date and hours from the kick-off in Amsterdam', () => {
		expect(stats.weekdays).toEqual([
			{ weekday: 6, count: 2 },
			{ weekday: 7, count: 1 }
		]);
		expect(stats.hours).toEqual([
			{ hour: 13, count: 1 },
			{ hour: 14, count: 1 }
		]);
		expect(stats.coverage).toEqual({ covered: 3, total: 4 });
		expect(stats.kickoffCoverage).toEqual({ covered: 2, total: 4 });
	});

	it('measures the days between matches', () => {
		// 0 days and 92 days (24 left in September, 31, 30, 7)
		expect(stats.gaps.average).toEqual({ value: 46, n: 2 });
		expect(stats.gaps.longest).toMatchObject({ days: 92, from: { matchId: 'b' } });
		expect(rhythmStats([]).gaps.longest).toBeNull();
		expect(rhythmStats([]).busiest).toEqual({ count: 0, days: [] });
	});
});
