// The feedback summary against a hand-computed fixture.
//
// Season 2026-2027, items on the 10 scale (score / 5 x 10):
//   m1, m2, m3: coach items wm4 ts3 pers5 sam4 pos2 (8 6 10 8 4, grade 7.2); self grade 8, 7, 9
//   m1, m2 also home team wm2 ts3 pers5 (4 6 10, grade 6.6667)
// Item means over matches, per match the mean of the others first:
//   wm (6 + 6 + 8) / 3 = 6.67, ts 6, pers 10, sam 8, pos 4; strongest pers, weakest pos
// Season 2025-2026: p1, p2, p3 with coach items 3 3 4 4 2 (6 6 8 8 4, grade 6.4)
//   changes wm +0.67, ts 0, pers +2, sam 0, pos 0
// Overall: m1 (8 + 7.2 + 6.6667) / 3 = 7.2889, m2 6.9556, m3 8.1, mean 7.448; before 6.4
// Self minus coach (0.8 - 0.2 + 1.8) / 3 = +0.8; self minus home team has n = 2: too little

import { describe, expect, it } from 'vitest';
import type { FeedbackItem } from '../../src/lib/feedback-items';
import {
	previousPeriod,
	summarise,
	type ManualEntry,
	type SummaryPeriod
} from '../../src/lib/server/stats/summary';
import { note } from '../helpers/stats-facts';
import type { GradeFact, MatchFact } from '../../src/lib/server/stats/types';

const ITEMS: FeedbackItem[] = [
	'wedstrijdmanagement',
	'toepassing_spelregels',
	'persoonlijkheid',
	'samenwerken',
	'positionering'
];

function form(source: GradeFact['source'], scores: number[]): GradeFact {
	const total = scores.reduce((sum, score) => sum + score, 0);
	return {
		source,
		score10: (total / (scores.length * 5)) * 10,
		formVersion: 'v2_1to5',
		itemScores: Object.fromEntries(scores.map((score, index) => [ITEMS[index], score]))
	};
}

const self = (score10: number): GradeFact => ({ source: 'self', score10 });
const coach = () => form('coach', [4, 3, 5, 4, 2]);
const home = () => form('home_team', [2, 3, 5]);

function fact(
	id: string,
	date: string | null,
	grades: GradeFact[],
	extra: Partial<MatchFact> = {}
): MatchFact {
	return {
		id,
		seasonId: 's',
		season: '2026-2027',
		scope: 'national',
		discipline: 'outdoor',
		date,
		classLabel: null,
		competitionName: null,
		category: null,
		home: null,
		away: null,
		homeScore: null,
		awayScore: null,
		cards: { green: null, yellow: null, red: null },
		partner: null,
		grades,
		shootout: false,
		...extra
	};
}

const current = [
	fact('m1', '2026-09-05', [self(8), coach(), home()], {
		notes: [note('coach', 'Goed gefloten')]
	}),
	fact('m2', '2026-09-12', [self(7), coach(), home()]),
	fact('m3', '2026-09-19', [self(9), coach()])
];
const earlier = ['p1', 'p2', 'p3'].map((id) =>
	fact(id, '2025-10-04', [form('coach', [3, 3, 4, 4, 2])], { season: '2025-2026' })
);
const season: SummaryPeriod = { kind: 'season', season: '2026-2027' };
const run = (
	facts: MatchFact[],
	manual: ManualEntry[] = [],
	query: Parameters<typeof summarise>[2] = { period: season }
) => summarise(facts, manual, query);
const item = (summary: ReturnType<typeof run>, name: FeedbackItem) =>
	summary.items.find((row) => row.item === name)!;

describe('the hand-computed season', () => {
	const summary = run([...current, ...earlier]);

	it('averages the items of others per match, on the 10 scale', () => {
		const values = summary.items.map((row) => Number(row.current.value!.toFixed(2)));
		expect(values).toEqual([6.67, 6, 10, 8, 4]);
		expect(summary.items.every((row) => row.current.n === 3)).toBe(true);
		expect(item(summary, 'wedstrijdmanagement').current.matchIds).toEqual(['m1', 'm2', 'm3']);
	});

	it('names the strongest and weakest item', () => {
		expect(summary.extremes).toEqual({
			state: 'named',
			strongest: ['persoonlijkheid'],
			weakest: ['positionering']
		});
	});

	it('compares with the previous season', () => {
		expect(summary.previous).toEqual({ kind: 'season', season: '2025-2026' });
		expect(summary.items.map((row) => Number(row.change!.toFixed(2)))).toEqual([0.67, 0, 2, 0, 0]);
		expect(summary.overall.current.value).toBeCloseTo(7.448, 3);
		expect(summary.overall.previous.value).toBeCloseTo(6.4, 10);
		expect(summary.overall.change).toBeCloseTo(1.048, 3);
		expect(summary.overall.previous.matchIds).toEqual(['p1', 'p2', 'p3']);
	});

	it('gives self minus others only from 3 matches', () => {
		const [fromCoach, fromPartner, fromHome] = summary.selfMinus;
		expect(fromCoach.value).toBeCloseTo(0.8, 10);
		expect(fromCoach.matchIds).toEqual(['m1', 'm2', 'm3']);
		expect(fromHome).toMatchObject({ value: null, n: 2, matchIds: ['m1', 'm2'] });
		expect(fromPartner).toMatchObject({ value: null, n: 0, matchIds: [] });
	});

	it('reports the coverage and quotes the form notes', () => {
		expect(summary.coverage.grades).toEqual(['m1', 'm2', 'm3']);
		expect(summary.coverage.items).toEqual(['m1', 'm2', 'm3']);
		expect(summary.coverage.notes).toEqual(['m1']);
		expect(summary.formNotes.map((note) => note.note)).toEqual(['Goed gefloten']);
		expect(summary.matches).toEqual(['m1', 'm2', 'm3']);
	});
});

describe('too little data and edge cases', () => {
	it('states nothing from 2 matches, and keeps n', () => {
		const summary = run(current.slice(0, 2));
		expect(item(summary, 'persoonlijkheid').current).toMatchObject({ value: null, n: 2 });
		expect(item(summary, 'persoonlijkheid').change).toBeNull();
		expect(summary.extremes).toEqual({ state: 'too_little' });
		expect(summary.overall.current.value).toBeNull();
		expect(summary.overall.change).toBeNull();
	});

	it('reports a change only when both sides reach 3', () => {
		const summary = run([...current, ...earlier.slice(0, 2)]);
		expect(item(summary, 'persoonlijkheid').change).toBeNull();
		expect(summary.overall.change).toBeNull();
	});

	it('shows ties as ties, at one decimal', () => {
		const summary = run(
			current.map((match) => ({ ...match, grades: [form('coach', [5, 5, 3, 2, 2])] }))
		);
		expect(summary.extremes).toEqual({
			state: 'named',
			strongest: ['wedstrijdmanagement', 'toepassing_spelregels'],
			weakest: ['samenwerken', 'positionering']
		});
	});

	it('names none when all items are equal, or only one has enough data', () => {
		const equal = run(current.map((m) => ({ ...m, grades: [form('coach', [4, 4, 4, 4, 4])] })));
		expect(equal.extremes).toEqual({ state: 'equal' });
		const one = run(current.map((m) => ({ ...m, grades: [form('coach', [4])] })));
		expect(one.extremes).toEqual({ state: 'too_little' });
	});

	it('keeps own item scores apart', () => {
		const own = current.map((match) => ({ ...match, grades: [form('self', [5, 5, 5, 5])] }));
		const summary = run(own);
		expect(item(summary, 'samenwerken').current).toMatchObject({ value: null, n: 0 });
		expect(item(summary, 'samenwerken').self).toMatchObject({ value: 10, n: 3 });
	});

	it('does not count a match without a grade as 0', () => {
		const summary = run([...current, fact('m4', '2026-09-26', [])]);
		expect(summary.overall.current.n).toBe(3);
		expect(summary.overall.current.value).toBeCloseTo(7.448, 3);
		expect(summary.matches).toContain('m4');
	});

	it('takes the equally long range before a range, also over a leap day', () => {
		expect(previousPeriod({ kind: 'range', from: '2028-03-01', to: '2028-03-31' })).toEqual({
			kind: 'range',
			from: '2028-01-30',
			to: '2028-02-29'
		});
		expect(previousPeriod({ kind: 'range', from: '2026-09-05', to: '2026-09-05' })).toEqual({
			kind: 'range',
			from: '2026-09-04',
			to: '2026-09-04'
		});
	});

	it('leaves undated matches out of a range and counts them; a season holds them', () => {
		const facts = [...current, fact('u', null, [self(1)])];
		const range = run(facts, [], {
			period: { kind: 'range', from: '2026-09-01', to: '2026-09-30' }
		});
		expect(range.matches).toEqual(['m1', 'm2', 'm3']);
		expect(range.undated).toBe(1);
		const whole = run(facts);
		expect(whole.matches).toContain('u');
		expect(whole.undated).toBe(0);
	});

	const entry = (id: string, date: string, extra: Partial<ManualEntry> = {}): ManualEntry => ({
		id,
		entryDate: date,
		type: 'tip',
		discipline: null,
		...extra
	});

	it('quotes the 5 newest tips and counts entries by their own date', () => {
		const manual = [1, 2, 3, 4, 5, 6].map((day) => entry(`t${day}`, `2026-09-0${day}`));
		manual.push(entry('old', '2026-07-31'), entry('first', '2026-08-01', { type: 'top' }));
		const summary = run(current, manual);
		expect(summary.tips.map((tip) => tip.id)).toEqual(['t6', 't5', 't4', 't3', 't2']);
		expect(summary.tops.map((top) => top.id)).toEqual(['first']);
		expect(summary.counts).toEqual({ top: 1, tip: 6, remark: 0 });
	});

	it('filters by discipline: matches by their own, entries by their linked match', () => {
		const facts = [...current, fact('z', '2026-12-05', [self(2)], { discipline: 'indoor' })];
		const manual = [entry('a', '2026-09-01'), entry('b', '2026-12-05', { discipline: 'indoor' })];
		const summary = run(facts, manual, { period: season, discipline: 'indoor' });
		expect(summary.matches).toEqual(['z']);
		expect(summary.entries.map((found) => found.id)).toEqual(['b']);
	});
});

describe('a chosen range', () => {
	it('reports the change against the equally long range before it', () => {
		// September has m1, m2, m3; the 30 days before it (2 to 31 August) hold the three earlier ones.
		const before = earlier.map((match) => ({ ...match, date: '2026-08-15', season: '2026-2027' }));
		const summary = run([...current, ...before], [], {
			period: { kind: 'range', from: '2026-09-01', to: '2026-09-30' }
		});
		expect(summary.previous).toEqual({ kind: 'range', from: '2026-08-02', to: '2026-08-31' });
		expect(item(summary, 'persoonlijkheid').change).toBeCloseTo(2, 10);
		expect(summary.overall.previous.matchIds).toEqual(['p1', 'p2', 'p3']);
		expect(summary.overall.change).toBeCloseTo(1.048, 3);
	});
});

describe('one remark on several matches', () => {
	const given = (id: string, date: string, author: string | null = 'Sam') =>
		fact(id, date, [], { notes: [{ source: 'coach', author, body: 'Rustig' }] });

	it('is quoted once, as the newest, so it does not fill every place', () => {
		const repeated = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((id) => given(id, '2026-10-01'));
		const summary = run([...current, ...repeated, given('other', '2026-10-02', 'Kim')]);
		expect(summary.formNotes.map((quote) => [quote.author, quote.matchIds.length])).toEqual([
			['Kim', 1],
			['Sam', 6],
			[null, 1]
		]);
		expect(summary.coverage.notes).toHaveLength(8);
	});
});

describe('a tournament note', () => {
	const cup = (id: string, date: string) =>
		fact(id, date, [], { scope: 'international', competitionName: 'Euro Cup' });
	const notes = [
		{ competitionName: 'euro cup', seasonId: 's', season: '2026-2027', body: 'Sterk' }
	];

	it('is quoted with every match of its tournament, and only when one is counted', () => {
		const facts = [...current, cup('i1', '2026-10-01'), cup('i2', '2026-10-02')];
		const summary = summarise(facts, [], { period: season }, notes);
		expect(summary.formNotes[0]).toMatchObject({
			source: 'tournament',
			matchId: null,
			match: 'euro cup 2026-2027',
			note: 'Sterk',
			matchIds: ['i1', 'i2']
		});
		expect(summary.formNotes[1]).toMatchObject({ source: 'coach', matchIds: ['m1'] });
		expect(summarise(current, [], { period: season }, notes).formNotes).toHaveLength(1);
	});
});
