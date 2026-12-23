import { describe, expect, it } from 'vitest';
import { teamFeedbackStats } from '../../src/lib/server/stats/team-feedback';
import { fact, grades } from '../helpers/stats-facts';

const facts = [
	// home wins: home graded as winner, away as loser
	fact({ homeScore: 3, awayScore: 1, grades: grades({ home_team: 9, away_team: 5 }) }),
	// away wins
	fact({ homeScore: 0, awayScore: 2, grades: grades({ home_team: 6 }) }),
	// draw: two grades, one match
	fact({ homeScore: 2, awayScore: 2, grades: grades({ home_team: 7, away_team: 8 }) }),
	// no score: the result is unknown
	fact({ grades: grades({ home_team: 10 }) })
];

describe('statistic 13: team feedback versus the result', () => {
	it('splits the grades by the result of the grading team', () => {
		const stats = teamFeedbackStats(facts);
		expect(stats.rows).toEqual([
			{ result: 'won', average: { value: 9, n: 1 } },
			{ result: 'drawn', average: { value: 7.5, n: 1 } },
			// (5 + 6) / 2
			{ result: 'lost', average: { value: 5.5, n: 2 } }
		]);
		expect(stats.coverage).toEqual({ covered: 3, total: 4 });
		expect(teamFeedbackStats([]).rows[0].average).toEqual({ value: null, n: 0 });
	});
});
