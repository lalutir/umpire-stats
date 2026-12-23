import { describe, expect, it } from 'vitest';
import { gradeStats } from '../../src/lib/server/stats/grades';
import type { TournamentFact } from '../../src/lib/server/stats/types';
import { fact, grades } from '../helpers/stats-facts';

// m1 outdoor 2025-2026: self 8, coach 6 -> overall 7
// m2 indoor  2025-2026: self 9          -> overall 9
// m3 no discipline, international "Euro Cup", no grade
// m4 international "euro  cup", no grade
const facts = [
	fact({ discipline: 'outdoor', grades: grades({ self: 8, coach: 6 }) }),
	fact({ discipline: 'indoor', grades: grades({ self: 9 }) }),
	fact({ scope: 'international', competitionName: 'Euro Cup' }),
	fact({ scope: 'international', competitionName: 'euro  cup' })
];
const tournament = (values: Partial<TournamentFact> = {}): TournamentFact => ({
	competitionName: 'Euro Cup',
	seasonId: 's1',
	season: '2025-2026',
	source: 'tournament_committee',
	score10: 8.5,
	...values
});

describe('gradeStats', () => {
	it('averages the overall grades per match and each source on its own', () => {
		const result = gradeStats(facts, []);
		// overall: (7 + 9) / 2 = 8 (n=2); self: (8 + 9) / 2 = 8.5; coach: 6
		expect(result.overall).toEqual({ value: 8, n: 2 });
		expect(result.sources.self).toEqual({ value: 8.5, n: 2 });
		expect(result.sources.coach).toEqual({ value: 6, n: 1 });
		expect(result.sources.partner).toEqual({ value: null, n: 0 });
		expect(result.coverage).toEqual({ covered: 2, total: 4 });
		expect(result.byDiscipline.map((g) => [g.key, g.overall.value])).toEqual([
			['indoor', 9],
			['outdoor', 7],
			['unknown', null]
		]);
		expect(result.bySeason).toHaveLength(1);
		expect(result.byClass.map((g) => g.key)).toEqual(['unknown']);
	});

	it('lists a tournament grade once and keeps it out of every match average', () => {
		const result = gradeStats(facts, [
			tournament({ source: 'other', score10: 5 }),
			tournament(),
			tournament({ competitionName: 'World Cup' })
		]);
		// the committee's grade wins; World Cup has no counted match
		expect(result.tournaments).toEqual([
			{
				seasonId: 's1',
				season: '2025-2026',
				competition: 'Euro Cup',
				competitionKey: 'euro cup',
				score10: 8.5,
				matches: 2
			}
		]);
		expect(result.overall).toEqual({ value: 8, n: 2 });
	});

	it('hides a tournament grade when its matches are not selected', () => {
		expect(gradeStats(facts.slice(0, 2), [tournament()]).tournaments).toEqual([]);
		// another season is another tournament
		expect(gradeStats(facts, [tournament({ seasonId: 's2' })]).tournaments).toEqual([]);
	});

	it('is null, not 0, without matches', () => {
		expect(gradeStats([], []).overall).toEqual({ value: null, n: 0 });
	});
});
