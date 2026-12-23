import { describe, expect, it } from 'vitest';
import { teamStats } from '../../src/lib/server/stats/teams';
import { fact, grades, team } from '../helpers/stats-facts';

const alfaH1 = team('Alfa H1', 'Alfa');
const alfaD1 = team('Alfa D1', 'Alfa');
const beta = team('Beta H1', 'Beta');
const solo = team('Solo');

// m1: Alfa H1 - Beta H1, grades self 8 and coach 6 (overall 7), 2025-09-01
// m2: Beta H1 - Alfa H1, grade self 9 (overall 9), 2025-10-01
// m3: Alfa H1 - Alfa D1 (derby), no grade, no date
// m4: Solo - (unknown), 2025-08-01
// m5: no teams at all
const facts = [
	fact({ home: alfaH1, away: beta, date: '2025-09-01', grades: grades({ self: 8, coach: 6 }) }),
	fact({ home: beta, away: alfaH1, date: '2025-10-01', grades: grades({ self: 9 }) }),
	fact({ home: alfaH1, away: alfaD1 }),
	fact({ home: solo, date: '2025-08-01' }),
	fact()
];

describe('teamStats', () => {
	it('counts a match for both teams, with the split, the last date and the mean grade', () => {
		const { rows, coverage } = teamStats(facts);
		// Alfa H1: m1, m2, m3 = 3; home m1 and m3 = 2; away m2 = 1; mean of 7 and 9 = 8 (n=2)
		// Beta H1: m1, m2 = 2; Alfa D1: m3 = 1; Solo: m4 = 1
		expect(rows.map((r) => [r.name, r.count, r.home, r.away, r.rank, r.tied])).toEqual([
			['Alfa H1', 3, 2, 1, 1, false],
			['Beta H1', 2, 1, 1, 2, false],
			['Alfa D1', 1, 0, 1, 3, true],
			['Solo', 1, 1, 0, 3, true]
		]);
		expect(rows[0].average).toEqual({ value: 8, n: 2 });
		expect(rows[0].lastDate).toBe('2025-10-01');
		expect(rows[0].lastId).toBe(facts[1].id);
		// no grade is null, never 0; no date is null
		expect(rows[2]).toMatchObject({ average: { value: null, n: 0 }, lastDate: null, lastId: null });
		// m5 has no team: 4 of 5
		expect(coverage).toEqual({ covered: 4, total: 5 });
	});

	it('rolls teams up to the club and counts a derby once', () => {
		const { rows } = teamStats(facts, true);
		// Alfa: m1, m2, m3 = 3 matches; at home in m1 and m3 = 2; away in m2 and m3 = 2
		expect(rows.map((r) => [r.key, r.count, r.home, r.away])).toEqual([
			['alfa', 3, 2, 2],
			['beta', 2, 1, 1],
			['solo', 1, 1, 0]
		]);
	});

	it('is empty without matches', () => {
		expect(teamStats([])).toEqual({ rows: [], coverage: { covered: 0, total: 0 } });
	});
});
