import { describe, expect, it } from 'vitest';
import { scorelineStats } from '../../src/lib/server/stats/scorelines';
import { fact } from '../helpers/stats-facts';

const score = (homeScore: number | null, awayScore: number | null, shootout = false) =>
	fact({ homeScore, awayScore, shootout });

describe('scorelineStats', () => {
	it('keeps 1-2 and 2-1 apart as played and merges them higher score first', () => {
		// 2-1 twice, 1-2 once (with shoot-out), 0-0 once; one with half a score, one without
		const result = scorelineStats([
			score(2, 1),
			score(2, 1),
			score(1, 2, true),
			score(0, 0),
			score(3, null),
			score(null, null)
		]);
		expect(result.played.map((r) => [r.score, r.count, r.rank, r.tied, r.shootouts])).toEqual([
			['2-1', 2, 1, false, 0],
			['0-0', 1, 2, true, 0],
			['1-2', 1, 2, true, 1]
		]);
		// 2-1 + 1-2 = 3
		expect(result.normalised.map((r) => [r.score, r.count])).toEqual([
			['2-1', 3],
			['0-0', 1]
		]);
		// cells[home][away], 3 x 3 as the highest score is 2
		expect(result.cells).toEqual([
			[1, 0, 0],
			[0, 0, 1],
			[0, 2, 0]
		]);
		expect(result.shootouts).toBe(1);
		expect(result.coverage).toEqual({ covered: 4, total: 6 });
	});

	it('leaves a score no match can have out of the grid, not out of the tables', () => {
		// 2000-0 is a misread import: the grid stays 2 x 2 for the 1-0
		const result = scorelineStats([score(1, 0), score(2000, 0)]);
		expect(result.cells).toEqual([
			[0, 0],
			[1, 0]
		]);
		expect(result.played.map((r) => r.score)).toEqual(['1-0', '2000-0']);
		expect(result.coverage).toEqual({ covered: 2, total: 2 });
	});

	it('has no cells without a score', () => {
		expect(scorelineStats([score(null, null)])).toMatchObject({
			played: [],
			normalised: [],
			cells: [],
			shootouts: 0
		});
	});
});
