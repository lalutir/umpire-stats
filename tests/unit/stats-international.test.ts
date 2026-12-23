import { describe, expect, it } from 'vitest';
import { internationalStats } from '../../src/lib/server/stats/international';
import type { TournamentFact } from '../../src/lib/server/stats/types';
import { fact, team } from '../helpers/stats-facts';

const abroad = { scope: 'international', competitionName: 'Proef Cup' } as const;
const facts = [
	fact({ ...abroad, category: 'Men', home: team('Nederland'), away: team('Belgie') }),
	fact({ ...abroad, category: 'men', home: team('Spanje'), away: team('Nederland') }),
	fact({ ...abroad, seasonId: 's0', season: '2024-2025' }),
	fact({ competitionName: 'Heren - Topklasse' })
];
const tournament = (source: TournamentFact['source'], score10: number): TournamentFact => ({
	competitionName: 'proef cup',
	seasonId: 's1',
	season: '2025-2026',
	source,
	score10
});

describe('statistic 21: international overview', () => {
	const stats = internationalStats(facts, [
		tournament('other', 6),
		tournament('tournament_committee', 8)
	]);

	it('lists the tournaments oldest first with one grade each', () => {
		expect(stats.total).toBe(3);
		expect(stats.tournaments.map((row) => [row.season, row.count, row.score10])).toEqual([
			['2024-2025', 1, null],
			['2025-2026', 2, 8]
		]);
	});

	it('counts matches per country, competition and category', () => {
		expect(stats.countries.map((row) => [row.label, row.count])).toEqual([
			['Nederland', 2],
			['Belgie', 1],
			['Spanje', 1]
		]);
		expect(stats.competitions.map((row) => [row.label, row.count])).toEqual([['Proef Cup', 3]]);
		expect(stats.categories.map((row) => [row.key, row.count])).toEqual([
			['men', 2],
			['unknown', 1]
		]);
		expect(stats.coverage).toEqual({ covered: 2, total: 3 });
		expect(internationalStats([], []).tournaments).toEqual([]);
	});
});
