import { describe, expect, it } from 'vitest';
import { completenessStats } from '../../src/lib/server/stats/completeness';
import { cards, fact, grades, team } from '../helpers/stats-facts';

const facts = [
	fact({
		id: 'a',
		date: '2025-09-01',
		home: team('Alfa H1'),
		away: team('Beta H1'),
		cards: cards(0, 0, 0),
		partner: { id: 'p', name: 'Anna Proef' },
		grades: grades({ self: 8, home_team: 7 })
	}),
	fact({ id: 'b', home: team('Alfa H1') }),
	fact({ id: 'c', scope: 'international', cards: cards(1, null, 0) })
];

describe('statistic 20: feedback completeness', () => {
	const stats = completenessStats(facts);

	it('expects forms for national matches only', () => {
		expect(stats.due).toBe(2);
		expect(stats.sources.map((row) => [row.source, row.present, row.missing])).toEqual([
			['self', 1, 1],
			['partner', 0, 2],
			['coach', 0, 2],
			['home_team', 1, 1],
			['away_team', 0, 2]
		]);
		expect(stats.matches.map((row) => [row.matchId, row.count])).toEqual([
			['a', 2],
			['b', 0]
		]);
	});

	it('lists what is still to fill in over all matches', () => {
		// b and c: no known cards, not two teams, no colleague
		expect(stats.todo).toEqual({ cards: 2, teams: 2, colleague: 2 });
		expect(completenessStats([]).due).toBe(0);
	});
});
