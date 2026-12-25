import { describe, expect, it } from 'vitest';
import { matchesDrill, selectMatches } from '../../src/lib/server/stats/filters';
import type { Drill, StatsFilter } from '../../src/lib/stats-query';
import { cards, fact, graded, note, grades, team } from '../helpers/stats-facts';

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

describe('the scope filter', () => {
	// The competition's scope counts; without one, the match's own.
	const facts = [
		fact({ id: 'n', competitionScope: 'national' }),
		fact({ id: 'd', competitionScope: 'district' }),
		fact({ id: 'o', competitionScope: 'other' }),
		fact({ id: 'i', scope: 'international' }),
		fact({ id: 'x' })
	];

	it.each<[StatsFilter['scope'], string[]]>([
		['national', ['n', 'x']],
		['district', ['d']],
		['other', ['o']],
		['international', ['i']]
	])('%s selects %o', (scope, expected) => {
		expect(selectMatches(facts, { scope }).map((match) => match.id)).toEqual(expected);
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

describe('the keys of statistics 7 to 21', () => {
	const id = (n: number) => `0190000${n}-0000-7000-8000-000000000000`;
	const x = fact({
		id: id(1),
		date: '2025-09-06',
		kickoffAt: '2025-09-06T12:00:00Z',
		venue: { key: 'proefpark', name: 'Proefpark' },
		hall: 'Veld 1',
		competitionName: 'Heren - Topklasse',
		home: team('Alfa H1'),
		away: team('Beta H1'),
		homeScore: 3,
		awayScore: 1,
		cards: cards(0, 0, 0),
		grades: [
			graded('self', 8, { formVersion: 'v2_1to5', itemScores: { samenwerken: 4 } }),
			graded('coach', 7, { author: 'Carla Proef' }),
			graded('home_team', 9)
		],
		notes: [note('coach', 'Goede positie', 'Carla Proef')]
	});
	const y = fact({ id: id(2), date: '2025-09-06', scope: 'international', category: 'Men' });
	const z = fact({ id: id(3) });
	const facts = [x, y, z];
	const picked = (drill: Drill) =>
		selectMatches(facts, {}, drill).map((match) => facts.indexOf(match));

	it.each<[Drill, number[]]>([
		[{ dscope: 'international' }, [1]],
		[{ item: 'samenwerken' }, [0]],
		[{ item: 'samenwerken', source: 'coach' }, []],
		[{ pair: 'coach' }, [0]],
		[{ pair: 'partner' }, []],
		[{ pair: 'coach', item: 'samenwerken' }, []],
		[{ result: 'won' }, [0]],
		[{ result: 'lost' }, []],
		[{ diff: 2 }, [0]],
		[{ outcome: 'home' }, [0]],
		[{ outcome: 'away' }, []],
		[{ month: '2025-09' }, [0, 1]],
		[{ day: '2025-09-06' }, [0, 1]],
		[{ days: 'multi' }, [0, 1]],
		// after the other conditions: one international match is no busy day
		[{ days: 'multi', dscope: 'international' }, []],
		[{ weekday: 6 }, [0, 1]],
		[{ hour: 14 }, [0]],
		[{ venue: 'proefpark', hall: 'veld 1' }, [0]],
		[{ venue: 'elders' }, []],
		[{ vs1: 'team:Beta H1', vs2: 'team:Alfa H1' }, [0]],
		[{ vs1: 'team:Beta H1', vs2: 'team:Gamma H1' }, []],
		[{ coach: 'carla proef' }, [0]],
		[{ cat: 'men' }, [1]],
		[{ cat: 'unknown' }, [0, 2]],
		[{ missing: 'cards' }, [1, 2]],
		[{ missing: 'teams' }, [1, 2]],
		[{ missing: 'colleague' }, [0, 1, 2]],
		[{ missing: 'partner' }, [0, 1, 2]],
		[{ missing: 'self' }, [1, 2]],
		[{ nq: 'POSITIE' }, [0]],
		[{ nq: 'positie', nsrc: 'self' }, []],
		[{ nsrc: 'coach' }, [0]],
		[{ overall: '8.0000' }, [0]],
		[{ rfrom: `2025-09-06~${id(2)}` }, [1]],
		[{ rto: `2025-09-06~${id(1)}` }, [0]],
		[{ has: 'items' }, [0]],
		[{ has: 'date' }, [0, 1]],
		[{ has: 'trend' }, [0]],
		[{ has: 'kickoff' }, [0]],
		[{ has: 'venue' }, [0]],
		[{ has: 'coach' }, [0]],
		[{ has: 'cardscore' }, [0]],
		[{ has: 'teamresult' }, [0]],
		[{ has: 'calibration' }, [0]],
		[{ has: 'note' }, [0]],
		[{ has: 'bothteams' }, [0]]
	])('%o selects %o', (drill, expected) => {
		expect(picked(drill)).toEqual(expected);
	});
});
