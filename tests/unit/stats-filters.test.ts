import { describe, expect, it } from 'vitest';
import { matchesDrill, selectMatches } from '../../src/lib/server/stats/filters';
import type { Drill, StatsFilter } from '../../src/lib/stats-query';
import { cards, fact, grades, team } from '../helpers/stats-facts';

const a = fact({
	id: 'a',
	discipline: 'outdoor',
	date: '2025-09-01',
	competitionName: 'Jongens O14 - Topklasse',
	home: team('Alfa H1', 'Alfa'),
	away: team('Beta H1', 'Beta'),
	homeScore: 4,
	awayScore: 6,
	cards: cards(1, 0, 0),
	partner: { id: 'p', name: 'Anna Proef' },
	grades: grades({ self: 8 }),
	shootout: true
});
const b = fact({
	id: 'b',
	seasonId: 's2',
	scope: 'international',
	discipline: 'indoor',
	date: '2026-12-01',
	competitionName: 'Euro Cup',
	category: 'Men',
	homeScore: 6,
	awayScore: 4,
	cards: cards(0, 0, 0)
});
const c = fact({ id: 'c', cards: cards(2, null, 0) });
const all = [a, b, c];
const ids = (filter: StatsFilter, drill?: Drill) =>
	selectMatches(all, filter, drill).map((match) => match.id);

describe('global filters', () => {
	it.each<[StatsFilter, string[]]>([
		[{}, ['a', 'b', 'c']],
		[{ season: 's2' }, ['b']],
		[{ discipline: 'outdoor' }, ['a']],
		[{ scope: 'international' }, ['b']],
		[{ scope: 'national' }, ['a', 'c']],
		[{ class: 'O14' }, ['a']],
		[{ class: 'Heren' }, ['b']],
		[{ class: 'unknown' }, ['c']],
		// inclusive; a match without a date is left out as soon as there is a bound
		[{ from: '2025-09-01' }, ['a', 'b']],
		[{ to: '2025-09-01' }, ['a']],
		[{ from: '2025-09-02', to: '2026-12-01' }, ['b']]
	])('%o selects %o', (filter, expected) => {
		expect(ids(filter)).toEqual(expected);
	});
});

describe('drill-down', () => {
	it.each<[Drill, string[]]>([
		[{ dseason: 's2' }, ['b']],
		[{ dclass: 'O14' }, ['a']],
		[{ ddiscipline: 'indoor' }, ['b']],
		[{ ddiscipline: 'unknown' }, ['c']],
		[{ team: 'team:Alfa H1' }, ['a']],
		[{ team: 'team:Alfa H1', side: 'away' }, []],
		[{ club: 'beta', side: 'away' }, ['a']],
		[{ score: '4-6' }, ['a']],
		[{ score: '6-4' }, ['b']],
		[{ norm: '6-4' }, ['a', 'b']],
		[{ has: 'teams' }, ['a']],
		[{ has: 'score' }, ['a', 'b']],
		[{ has: 'shootout' }, ['a']],
		[{ has: 'cards' }, ['a', 'b']],
		[{ has: 'grade' }, ['a']],
		[{ has: 'comp' }, ['a', 'b']],
		[{ has: 'partner' }, ['a']],
		// c has 2 green but an unknown yellow: its cards count nowhere
		[{ cards: 'green' }, ['a']],
		[{ cards: 'any' }, ['a']],
		[{ cards: 'none' }, ['b']],
		[{ cards: 'yellow' }, []],
		[{ cards: 'red' }, []],
		[{ maxcards: 1 }, ['a']],
		[{ maxcards: 0 }, ['b']],
		[{ source: 'self' }, ['a']],
		[{ source: 'coach' }, []],
		[{ comp: 'euro cup' }, ['b']],
		[{ comp: 'unknown' }, ['c']],
		[{ level: 'topklasse' }, ['a']],
		[{ level: 'unknown' }, ['b', 'c']],
		[{ partner: 'p' }, ['a']],
		[{ tseason: 's2', tcomp: 'euro cup' }, ['b']],
		[{ tseason: 's1', tcomp: 'euro cup' }, []]
	])('%o selects %o', (drill, expected) => {
		expect(all.filter((match) => matchesDrill(match, drill)).map((match) => match.id)).toEqual(
			expected
		);
	});

	it('combines with the filters', () => {
		expect(ids({ scope: 'national' }, { norm: '6-4' })).toEqual(['a']);
		expect(ids({ season: 's2' }, { dseason: 's1' })).toEqual([]);
	});
});
