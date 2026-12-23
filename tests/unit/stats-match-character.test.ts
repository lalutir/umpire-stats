import { describe, expect, it } from 'vitest';
import { matchCharacterStats } from '../../src/lib/server/stats/match-character';
import { cards, fact } from '../helpers/stats-facts';

const facts = [
	fact({ id: 'a', homeScore: 4, awayScore: 1, cards: cards(1, 1, 0) }),
	fact({ id: 'b', homeScore: 2, awayScore: 2, cards: cards(0, 0, 0) }),
	fact({ id: 'c', homeScore: 0, awayScore: 3 }),
	fact({ id: 'd', homeScore: 5, awayScore: 2, cards: cards(4, 0, 0) }),
	fact({ id: 'e', cards: cards(9, 9, 9) })
];

describe('statistic 14: goals and match character', () => {
	const stats = matchCharacterStats(facts);

	it('counts goals, differences and outcomes over the matches with a score', () => {
		// 5 + 4 + 3 + 7 = 19 over 4
		expect(stats.goals).toEqual({ value: 4.75, n: 4 });
		expect(stats.differences).toEqual([
			{ diff: 0, count: 1 },
			{ diff: 3, count: 3 }
		]);
		expect(stats.outcomes.map((row) => row.count)).toEqual([2, 1, 1]);
		expect(stats.highest.map((row) => row.matchId)).toEqual(['d', 'a', 'b', 'c']);
		expect(stats.coverage).toEqual({ covered: 4, total: 5 });
	});

	it('averages cards per goal difference over the matches with known cards', () => {
		// difference 3: a has 2 and d has 4, c is unknown
		expect(stats.cards).toEqual([
			{ diff: 0, average: { value: 0, n: 1 } },
			{ diff: 3, average: { value: 3, n: 2 } }
		]);
		expect(stats.cardCoverage).toEqual({ covered: 3, total: 5 });
		expect(matchCharacterStats([]).goals).toEqual({ value: null, n: 0 });
	});
});
