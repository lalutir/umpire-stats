import { describe, expect, it } from 'vitest';
import { colleagueDetail } from '../../src/lib/server/stats/colleague-detail';
import { cards, fact, grades } from '../helpers/stats-facts';

const anna = { id: 'anna', name: 'Anna Proef' };
const facts = [
	fact({
		id: 'a',
		date: '2025-09-01',
		partner: anna,
		cards: cards(2, 1, 0),
		grades: grades({ self: 8, partner: 6 })
	}),
	fact({ id: 'b', date: '2025-10-01', partner: anna, grades: grades({ self: 7 }) }),
	fact({ id: 'c', partner: anna, cards: cards(0, 0, 0) }),
	fact({ id: 'd', partner: { id: 'bram', name: 'Bram Proef' }, grades: grades({ self: 1 }) })
];

describe('statistic 19: colleague detail', () => {
	it('shows everything together with one colleague', () => {
		const detail = colleagueDetail(facts, 'anna');
		expect(detail.count).toBe(3);
		expect(detail.self).toEqual({ value: 7.5, n: 2 });
		expect(detail.given).toEqual({ value: 6, n: 1 });
		// b's cards are unknown: 3 cards over 2 matches
		expect(detail.cards).toMatchObject({ known: 2, green: 2, yellow: 1, average: 1.5 });
		expect(detail.matches.map((row) => [row.matchId, row.cards])).toEqual([
			['b', null],
			['a', 3],
			['c', 0]
		]);
		expect(detail.cardCoverage).toEqual({ covered: 2, total: 3 });
		expect(colleagueDetail([], 'anna').count).toBe(0);
	});
});
