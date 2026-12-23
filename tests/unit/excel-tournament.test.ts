import { describe, expect, it } from 'vitest';
import { groupTournaments, type TournamentRow } from '../../src/lib/server/import/excel/tournament';

const row = (
	competition: string | null,
	legacy: number | null,
	legacyTyped = true,
	season = '2025-2026'
): TournamentRow => ({ season, competition, legacy, legacyTyped });

describe('tournament grades', () => {
	it('makes one grade of a Cijfer typed identically on every row of a competition and season', () => {
		const groups = groupTournaments([
			row('Master World Cup', 7.4),
			row('Master World Cup', 7.4),
			row('Master World Cup', 7.4)
		]);
		expect(groups).toEqual([
			{
				key: '2025-2026|master world cup',
				season: '2025-2026',
				competition: 'Master World Cup',
				rows: 3,
				typed: [7.4, 7.4, 7.4],
				status: 'grade',
				score10: 7.4
			}
		]);
	});

	it('makes no grade of differing typed values and says so', () => {
		const [group] = groupTournaments([row('Friendly', 6), row('Friendly', 7)]);
		expect(group.status).toBe('mixed');
		expect(group.score10).toBeNull();
		expect(group.typed).toEqual([6, 7]);
	});

	it('lets a formula or an empty Cijfer neither count nor contradict', () => {
		const [group] = groupTournaments([
			row('Master World Cup', 7.4),
			row('Master World Cup', 5.1, false), // a formula
			row('Master World Cup', null, false), // empty
			row('Master World Cup', 7.4)
		]);
		expect(group).toMatchObject({ status: 'grade', score10: 7.4, rows: 4, typed: [7.4, 7.4] });
	});

	it('has no grade when nothing is typed', () => {
		const [group] = groupTournaments([
			row('Master World Cup', 6, false),
			row('Master World Cup', null, false)
		]);
		expect(group.status).toBe('none');
		expect(group.score10).toBeNull();
	});

	it('keeps seasons and competitions apart, and ignores spelling differences in case and spacing', () => {
		const groups = groupTournaments([
			row('Master World Cup', 7.4),
			row('master  world cup', 7.4),
			row('Master World Cup', 8, true, '2026-2027'),
			row('Friendly', 6)
		]);
		expect(groups.map((g) => [g.competition, g.season, g.rows, g.status])).toEqual([
			['Master World Cup', '2025-2026', 2, 'grade'],
			['Master World Cup', '2026-2027', 1, 'grade'],
			['Friendly', '2025-2026', 1, 'grade']
		]);
	});

	it('gives a row without a competition no tournament', () => {
		expect(groupTournaments([row(null, 7.4), row('', 7.4), row('  ', 7.4)])).toEqual([]);
	});
});
