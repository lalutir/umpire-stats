import { describe, expect, it } from 'vitest';
import { selectMatches } from '../../src/lib/server/stats/filters';
import { roundStats } from '../../src/lib/server/stats/rounds';
import { fact } from '../helpers/stats-facts';

// Hand computed: 6 matches, 5 with a round.
//   2026-2027  Silver Cup   'Ronde 1' twice (one spelled 'ronde  1'), 'Ronde 2' once
//   2026-2027  league       no round
//   2025-2026  Silver Cup   'Ronde 1' once
//   2025-2026  no competition  'Finale' once
const cup = { competitionName: 'Silver Cup', seasonId: 's2', season: '2026-2027' };
const older = { seasonId: 's1', season: '2025-2026' };
const facts = [
	fact({ id: 'a', ...cup, date: '2026-10-10', round: 'Ronde 2' }),
	fact({ id: 'b', ...cup, date: '2026-09-05', round: 'Ronde 1' }),
	fact({ id: 'c', ...cup, date: '2026-09-06', round: 'ronde 1' }),
	fact({ id: 'd', ...cup, competitionName: 'Heren - 2e klasse', round: null }),
	fact({ id: 'e', ...cup, ...older, date: '2025-09-05', round: 'Ronde 1' }),
	fact({ id: 'f', ...older, competitionName: null, classLabel: null, round: 'Finale' })
];

describe('statistic 22: rounds per tournament', () => {
	const { rounds, coverage } = roundStats(facts);

	it('counts the matches per season, competition and round', () => {
		expect(rounds.map((row) => [row.season, row.competition, row.round, row.count])).toEqual([
			['2026-2027', 'Silver Cup', 'Ronde 1', 2],
			['2026-2027', 'Silver Cup', 'Ronde 2', 1],
			['2025-2026', null, 'Finale', 1],
			['2025-2026', 'Silver Cup', 'Ronde 1', 1]
		]);
	});

	it('says how many matches have a round', () => {
		expect(coverage).toEqual({ covered: 5, total: 6 });
	});

	it('selects exactly the counted matches behind each number', () => {
		for (const row of rounds) {
			const drill = { dseason: row.seasonId, comp: row.competitionKey, round: row.roundKey };
			expect(selectMatches(facts, {}, drill)).toHaveLength(row.count);
		}
		expect(selectMatches(facts, {}, { has: 'round' })).toHaveLength(5);
	});
});
