import { describe, expect, it } from 'vitest';
import { feedbackStats } from '../../src/lib/server/stats/feedback';
import { fact, graded, grades } from '../helpers/stats-facts';

const facts = [
	fact({
		id: 'a',
		date: '2025-09-01',
		grades: [
			graded('coach', 8, { note: 'Goede  Positie', author: 'Coach Proef' }),
			graded('self', 8, { note: '   ' })
		]
	}),
	fact({ id: 'b', date: '2025-10-01', grades: [graded('home_team', 8, { note: 'Rustig' })] }),
	fact({ id: 'c', grades: [graded('self', 8, { note: 'positie beter' })] }),
	fact({ id: 'd', grades: grades({ self: 7 }) })
];

describe('statistic 12: feedback log', () => {
	it('lists the notes newest first, undated last, blank ones left out', () => {
		const stats = feedbackStats(facts);
		expect(stats.entries.map((entry) => [entry.matchId, entry.source])).toEqual([
			['b', 'home_team'],
			['a', 'coach'],
			['c', 'self']
		]);
		expect(stats.matches).toBe(3);
		// d has a grade but no note
		expect(stats.coverage).toEqual({ covered: 3, total: 4 });
	});

	it('searches without case or spacing and filters by source', () => {
		expect(feedbackStats(facts, { q: 'goede positie' }).entries).toHaveLength(1);
		expect(feedbackStats(facts, { q: 'positie' }).matches).toBe(2);
		expect(feedbackStats(facts, { q: 'positie', source: 'self' }).entries[0].matchId).toBe('c');
		expect(feedbackStats(facts, { source: 'away_team' }).entries).toEqual([]);
		expect(feedbackStats([]).entries).toEqual([]);
	});
});
