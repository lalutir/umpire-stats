import { describe, expect, it } from 'vitest';
import { cardStats } from '../../src/lib/server/stats/cards';
import { cards, fact } from '../helpers/stats-facts';

// m1 2025-2026 Heren: 2 green, 1 yellow, 0 red (3)
// m2 2025-2026 Heren: 0 0 0 (a match without a card)
// m3 2026-2027 Dames: 1 0 1 (2)
// m4 2026-2027 Dames: green 5, yellow unknown: not counted at all
const facts = [
	fact({ classLabel: 'Heren 1e klasse', cards: cards(2, 1, 0) }),
	fact({ classLabel: 'Heren 1e klasse', cards: cards(0, 0, 0) }),
	fact({ seasonId: 's2', season: '2026-2027', classLabel: 'Dames', cards: cards(1, 0, 1) }),
	fact({ seasonId: 's2', season: '2026-2027', classLabel: 'Dames', cards: cards(5, null, 0) })
];

describe('cardStats', () => {
	it('counts only matches whose three counts are known', () => {
		const result = cardStats(facts);
		// totals over m1..m3: green 3, yellow 1, red 1, all 5; average 5 / 3; maximum 3
		expect(result.overall).toEqual({
			known: 3,
			green: 3,
			yellow: 1,
			red: 1,
			total: 5,
			average: 5 / 3,
			max: 3,
			none: 1
		});
		expect(result.coverage).toEqual({ covered: 3, total: 4 });
	});

	it('breaks down per season (newest first) and per class group', () => {
		const result = cardStats(facts);
		// 2026-2027: only m3: total 2, average 2. 2025-2026: m1 and m2: total 3, average 1.5
		expect(result.bySeason.map((g) => [g.label, g.summary.total, g.summary.average])).toEqual([
			['2026-2027', 2, 2],
			['2025-2026', 3, 1.5]
		]);
		expect(result.byClass.map((g) => [g.key, g.summary.known])).toEqual([
			['Heren', 2],
			['Dames', 1]
		]);
	});

	it('has no average and no maximum without known cards (not 0)', () => {
		expect(cardStats([fact()]).overall).toMatchObject({ known: 0, average: null, max: null });
	});
});
