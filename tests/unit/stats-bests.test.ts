import { describe, expect, it } from 'vitest';
import { bestsStats } from '../../src/lib/server/stats/bests';
import { fact, grades, graded } from '../helpers/stats-facts';

const day = (n: number) => `2025-09-${String(n).padStart(2, '0')}`;
const team = (score10: number, itemScores: number[], formVersion: 'v1_1to3' | 'v2_1to5') =>
	graded('home_team', score10, { formVersion, itemScores });

const facts = [
	// every item 3 of 5: at level
	fact({ id: 'a', date: day(1), grades: [team(6, [3, 3, 3], 'v2_1to5')] }),
	// every item 2 of 3: at level
	fact({ id: 'b', date: day(2), grades: [team(6.67, [2, 2, 2], 'v1_1to3')] }),
	// one item 2 of 5: below, although the grade is 6.67
	fact({ id: 'c', date: day(3), grades: [team(6.67, [2, 4, 4], 'v2_1to5')] }),
	// without items 6.0 is enough
	fact({ id: 'd', date: day(4), grades: grades({ self: 6 }) }),
	// ungraded: breaks the run
	fact({ id: 'e', date: day(5) }),
	fact({ id: 'f', date: day(6), grades: grades({ self: 9 }) }),
	fact({ id: 'g', date: day(7), grades: grades({ self: 9 }) })
];

describe('statistic 11: personal bests', () => {
	const stats = bestsStats(facts);

	it('finds the highest and lowest overall grade with ties', () => {
		expect(stats.highest).toEqual({ value: 9, key: '9.0000', count: 2 });
		expect(stats.lowest).toEqual({ value: 6, key: '6.0000', count: 2 });
	});

	it('finds the best and weakest item, one value per match', () => {
		// wedstrijdmanagement: 6, 6.67, 4 -> 5.56
		// toepassing_spelregels and persoonlijkheid: 6, 6.67, 8 -> 6.89
		expect(stats.weakestItems.map((entry) => entry.item)).toEqual(['wedstrijdmanagement']);
		expect(stats.bestItems.map((entry) => entry.item)).toEqual([
			'toepassing_spelregels',
			'persoonlijkheid'
		]);
		expect(stats.bestItems[0].average.n).toBe(3);
	});

	it('lists every longest run of matches at level', () => {
		// a-b and f-g are both two long; c is below and e has no grade
		expect(stats.runs.map((run) => [run.length, run.from, run.to])).toEqual([
			[2, `${day(1)}~a`, `${day(2)}~b`],
			[2, `${day(6)}~f`, `${day(7)}~g`]
		]);
	});

	it('marks every 50th dated match and leaves undated ones out', () => {
		const many = Array.from({ length: 101 }, (_, index) =>
			fact({ id: `n${String(index).padStart(3, '0')}`, date: '2025-01-01' })
		);
		const marks = bestsStats([...many, fact({ id: 'undated' })]);
		expect(marks.milestones.map((entry) => [entry.number, entry.matchId])).toEqual([
			[50, 'n049'],
			[100, 'n099']
		]);
		expect(marks.coverage).toEqual({ covered: 101, total: 102 });
		expect(marks.runs).toEqual([]);
		expect(marks.highest).toBeNull();
		expect(bestsStats([]).bestItems).toEqual([]);
	});
});
