// The season report against a hand-computed fixture. All names are fictional.
//
// Season 2026-2027, 8 played matches (coach items on the 10 scale: score / 5 x 10):
//   a  national outdoor 2026-09-05 'Heren - Topklasse'          cards 1/0/0  self 8, coach 43542 = 7.2
//   b  national outdoor 2026-09-12 'Heren - Topklasse'          cards 2/1/0  self 7, coach 33333 = 6
//   c  national indoor  2026-12-05 'Dames O18 - Hoofdklasse'    cards 0/0/0  self 9, coach 55555 = 10
//   d  national (unknown discipline) 2026-10-03, no competition cards 1/?/0  no grade
//   e  international outdoor 2026-10-10 'Testbeker' Men         cards 0/0/1
//   f  international outdoor 2026-10-10 'Testbeker' Men         cards unknown
//   g  international outdoor 2026-10-11 'Testbeker' Men         cards unknown
//   h  international outdoor, no date,  'Testbeker' Men         cards unknown
//
// Discipline: outdoor 6 (a b e f g h), indoor 1, unknown 1. Competition: Testbeker 4, Heren 2,
// Dames 1, unknown 1 (known 7 of 8). Level: Topklasse 2, Hoofdklasse 1, unknown 5 (3 of 8).
// Group: Heren 6 (a b e f g h), O18 1, unknown 1 (7 of 8).
// Tournament: 4 matches, 2 days (10 and 11 October), date known for 3 of 4, committee grade 8,5.
// Overall: a 7.6, b 6.5, c 9.5 -> 23.6 / 3 (n=3). The tournament grade is not in it.
// Cards over a, b, c, e (4 of 8): green 3, yellow 1, red 1, total 5, average 1.25, max 3, none 1.
//
// Season 2025-2026, p1 p2 p3 outdoor, coach 33442 = 6.4, p1 also self 6 (overall 6.2):
//   overall (6.2 + 6.4 + 6.4) / 3 = 19 / 3; change 23.6 / 3 - 19 / 3 = 4.6 / 3
//   self: now 8 (n=3), before 6 (n=1): no change. coach: 23.2 / 3 and 6.4, change 4 / 3
//   coach items now wm 8, ts 22/3, pers 26/3, sam 8, pos 20/3; before 6, 6, 8, 8, 4

import { describe, expect, it } from 'vitest';
import { FEEDBACK_ITEMS } from '../../src/lib/feedback-items';
import { selectMatches } from '../../src/lib/server/stats/filters';
import { gradeStats } from '../../src/lib/server/stats/grades';
import {
	buildReport,
	REPORT_SECTIONS,
	type ReportData,
	type ReportEntry,
	type ReportQuery
} from '../../src/lib/server/stats/report';
import { summarise } from '../../src/lib/server/stats/summary';
import type { MatchFact } from '../../src/lib/server/stats/types';
import { cards, fact, graded, note, team } from '../helpers/stats-facts';

const coach = (scores: number[]) =>
	graded('coach', (scores.reduce((sum, score) => sum + score, 0) / 25) * 10, {
		formVersion: 'v2_1to5',
		itemScores: Object.fromEntries(FEEDBACK_ITEMS.coach.map((item, i) => [item, scores[i]])),
		author: 'Carla Coach'
	});

const now = (values: Partial<MatchFact>) =>
	fact({ seasonId: 's26', season: '2026-2027', discipline: 'outdoor', ...values });
const before = (values: Partial<MatchFact>) =>
	fact({ seasonId: 's25', season: '2025-2026', discipline: 'outdoor', ...values });
const abroad = (id: string, date: string | null, extra: Partial<MatchFact> = {}) =>
	now({
		id,
		date,
		scope: 'international',
		competitionName: 'Testbeker',
		category: 'Men',
		...extra
	});

const matches: MatchFact[] = [
	now({
		id: 'a',
		date: '2026-09-05',
		competitionName: 'Heren - Topklasse',
		cards: cards(1, 0, 0),
		grades: [graded('self', 8), coach([4, 3, 5, 4, 2])],
		notes: [note('coach', 'QUOTE-coach', 'Carla Coach')],
		partner: { id: 'p', name: 'Paul Partner' },
		home: team('Testteam Rood'),
		away: team('Testteam Blauw')
	}),
	now({
		id: 'b',
		date: '2026-09-12',
		competitionName: 'Heren - Topklasse',
		cards: cards(2, 1, 0),
		grades: [graded('self', 7), coach([3, 3, 3, 3, 3])]
	}),
	now({
		id: 'c',
		date: '2026-12-05',
		discipline: 'indoor',
		competitionName: 'Dames O18 - Hoofdklasse',
		cards: cards(0, 0, 0),
		grades: [graded('self', 9), coach([5, 5, 5, 5, 5])]
	}),
	now({ id: 'd', date: '2026-10-03', discipline: null, cards: cards(1, null, 0) }),
	abroad('e', '2026-10-10', { cards: cards(0, 0, 1) }),
	abroad('f', '2026-10-10'),
	abroad('g', '2026-10-11'),
	abroad('h', null),
	before({ id: 'p1', date: '2025-10-04', grades: [graded('self', 6), coach([3, 3, 4, 4, 2])] }),
	before({ id: 'p2', date: '2025-10-11', grades: [coach([3, 3, 4, 4, 2])] }),
	before({ id: 'p3', date: '2025-10-18', grades: [coach([3, 3, 4, 4, 2])] })
];

const entry = (id: string, values: Partial<ReportEntry>): ReportEntry => ({
	id,
	entryDate: '2026-09-20',
	type: 'tip',
	discipline: 'outdoor',
	fromKind: 'self',
	fromName: null,
	item: null,
	pointStatus: null,
	text: id,
	...values
});

const data: ReportData = {
	matches,
	tournaments: [
		{
			competitionName: 'Testbeker',
			seasonId: 's26',
			season: '2026-2027',
			source: 'tournament_committee',
			score10: 8.5
		}
	],
	events: [],
	tournamentNotes: [
		{
			competitionName: 'Testbeker',
			seasonId: 's26',
			season: '2026-2027',
			body: 'QUOTE-toernooi'
		}
	],
	entries: [
		// Open since an earlier season.
		entry('e1', {
			entryDate: '2025-05-01',
			fromKind: 'coach',
			fromName: 'Cor Coachman',
			pointStatus: 'open',
			text: 'PUNT-coach'
		}),
		entry('e2', {
			entryDate: '2026-09-01',
			discipline: null,
			pointStatus: 'in_progress',
			text: 'PUNT-zelf'
		}),
		entry('e3', { entryDate: '2026-10-02', pointStatus: 'done', text: 'PUNT-klaar' }),
		// Finished in an earlier season: not in this report.
		entry('e4', { entryDate: '2025-09-01', pointStatus: 'done', text: 'PUNT-oud' }),
		entry('e5', { fromKind: 'colleague', fromName: 'Piet Collega', text: 'TIP-collega' }),
		entry('e6', {
			entryDate: '2026-09-21',
			type: 'top',
			discipline: 'indoor',
			fromKind: 'coach',
			fromName: 'Cor Coachman',
			text: 'TOP-coach'
		})
	]
};

const query = (values: Partial<ReportQuery> = {}): ReportQuery => ({
	season: '2026-2027',
	sections: REPORT_SECTIONS,
	quotes: false,
	names: false,
	...values
});
const build = (values: Partial<ReportQuery> = {}) => buildReport(data, query(values));
const counts = (rows: { key: string; label?: string; count: number }[]) =>
	Object.fromEntries(rows.map((row) => [row.label ?? row.key, row.count]));

describe('the hand-computed season', () => {
	const report = build();

	it('counts the matches of the season and how complete they are', () => {
		expect(report.total).toBe(8);
		expect(report.previousSeason).toBe('2025-2026');
		expect(report.period).toEqual({
			dates: { covered: 7, total: 8 },
			competitions: { covered: 7, total: 8 },
			grades: { covered: 3, total: 8 },
			items: { covered: 3, total: 8 },
			cards: { covered: 4, total: 8 },
			undated: 0,
			unknownDiscipline: 0
		});
	});

	it('counts by discipline, competition, level and group, unknown included', () => {
		const part = report.matches!;
		expect(counts(part.disciplines)).toEqual({ outdoor: 6, indoor: 1, unknown: 1 });
		expect(counts(part.competitions)).toEqual({
			Testbeker: 4,
			'Heren - Topklasse': 2,
			'Dames O18 - Hoofdklasse': 1,
			unknown: 1
		});
		expect(counts(part.levels)).toEqual({ Topklasse: 2, Hoofdklasse: 1, unknown: 5 });
		expect(counts(part.groups)).toEqual({ Heren: 6, O18: 1, unknown: 1 });
		expect(part.coverage).toEqual({
			discipline: { covered: 7, total: 8 },
			competition: { covered: 7, total: 8 },
			level: { covered: 3, total: 8 },
			group: { covered: 7, total: 8 }
		});
	});

	it('lists tournaments with their days, leaving the undated match out of the days', () => {
		expect(report.tournaments).toEqual({
			rows: [
				{
					key: 's26 testbeker',
					name: 'Testbeker',
					first: '2026-10-10',
					count: 4,
					days: 2,
					dated: 3,
					score10: 8.5
				}
			],
			days: 2,
			coverage: { tournament: { covered: 4, total: 4 }, date: { covered: 3, total: 4 } }
		});
	});

	it('averages the grades next to the previous season', () => {
		const grades = report.grades!;
		expect(grades.overall.current.value).toBeCloseTo(23.6 / 3, 10);
		expect(grades.overall.previous.value).toBeCloseTo(19 / 3, 10);
		expect(grades.overall.change).toBeCloseTo(4.6 / 3, 10);
		expect(grades.sources.map((row) => row.source)).toEqual(['self', 'coach']);
		const [self, fromCoach] = grades.sources;
		expect(self).toMatchObject({
			current: { value: 8, n: 3 },
			previous: { value: 6, n: 1 },
			change: null
		});
		expect(fromCoach.change).toBeCloseTo(4 / 3, 10);
	});

	it('averages every item per source next to the previous season', () => {
		const items = report.grades!.items;
		expect(items.map((row) => `${row.item} ${row.source}`)).toEqual(
			FEEDBACK_ITEMS.coach.map((item) => `${item} coach`)
		);
		const round = (value: number | null) => Number(value!.toFixed(4));
		expect(items.map((row) => round(row.current.value))).toEqual([8, 7.3333, 8.6667, 8, 6.6667]);
		expect(items.map((row) => round(row.previous.value))).toEqual([6, 6, 8, 8, 4]);
		expect(items.map((row) => round(row.change))).toEqual([2, 1.3333, 0.6667, 0, 2.6667]);
		expect(report.grades!.coverage.items).toEqual({ covered: 3, total: 8 });
	});

	it('counts cards over the matches with all three known', () => {
		expect(report.cards).toEqual({
			overall: {
				known: 4,
				green: 3,
				yellow: 1,
				red: 1,
				total: 5,
				average: 1.25,
				max: 3,
				none: 1
			},
			coverage: { covered: 4, total: 8 }
		});
	});

	it('gives the same numbers as the statistics and feedback functions', () => {
		const selected = selectMatches(matches, { season: 's26' });
		expect(report.grades!.overall.current).toEqual(gradeStats(selected, []).overall);
		const feedback = summarise(
			matches,
			data.entries,
			{ period: { kind: 'season', season: '2026-2027' } },
			data.tournamentNotes
		);
		expect(report.summary!.overall.change).toBe(feedback.overall.change);
		expect(report.summary!.extremes).toEqual(feedback.extremes);
		expect(report.summary!.counts).toEqual(feedback.counts);
		expect(report.summary!.counts).toEqual({ top: 1, tip: 3, remark: 0 });
	});

	it('shows open points of every period and finished ones of this one', () => {
		expect(report.points!.map((point) => point.id)).toEqual(['e1', 'e2', 'e3']);
	});
});

// Recorded tournaments over the same season: 'Testbeker 2026' (linked to the competition, e and f
// linked, days 10 and 9 October) takes g and h too: 4 matches, days 9, 10, 11 = 3, grade 8,5.
// 'Zaaltoernooi' (national indoor, c linked, day 5 December): 1 match, 1 day. 'Kamp' has a day and
// no match. Total days 5; 5 matches, 4 dated.
describe('recorded tournaments', () => {
	const event = (id: string, values: Partial<ReportData['events'][number]>) => ({
		id,
		name: id,
		season: '2026-2027',
		discipline: 'outdoor' as const,
		competitionKey: null,
		days: [],
		matchIds: [],
		...values
	});
	const events = [
		event('Testbeker 2026', {
			competitionKey: 'testbeker',
			days: ['2026-10-09', '2026-10-10'],
			matchIds: ['e', 'f']
		}),
		event('Zaaltoernooi', { discipline: 'indoor', days: ['2026-12-05'], matchIds: ['c'] }),
		event('Kamp', { days: ['2026-08-22'] }),
		event('Vorig seizoen', { season: '2025-2026', days: ['2025-10-04'], matchIds: ['p1'] })
	];
	const part = (values: Partial<ReportQuery> = {}) =>
		buildReport({ ...data, events }, query(values)).tournaments!;
	const rows = (values: Partial<ReportQuery> = {}) =>
		part(values).rows.map((row) => [row.name, row.count, row.days, row.score10]);

	it('lists them with their days and takes the unlinked matches of their competition', () => {
		expect(rows()).toEqual([
			['Kamp', 0, 1, null],
			['Testbeker 2026', 4, 3, 8.5],
			['Zaaltoernooi', 1, 1, null]
		]);
		expect(part().days).toBe(5);
		expect(part().coverage).toEqual({
			tournament: { covered: 5, total: 5 },
			date: { covered: 4, total: 5 }
		});
	});

	it('narrows by discipline and dates', () => {
		expect(rows({ discipline: 'indoor' })).toEqual([['Zaaltoernooi', 1, 1, null]]);
		expect(rows({ from: '2026-10-10', to: '2026-10-10' })).toEqual([['Testbeker 2026', 2, 1, 8.5]]);
	});

	it('keeps the grade on a tournament that holds every match without the competition link', () => {
		const all = [event('Los', { matchIds: ['e', 'f', 'g', 'h'] })];
		const report = buildReport({ ...data, events: all }, query());
		expect(report.tournaments!.rows).toMatchObject([{ name: 'Los', count: 4, score10: 8.5 }]);
	});
});

describe('narrowing', () => {
	it('keeps the previous season whole when a date range narrows this one', () => {
		const report = build({ from: '2026-10-01', to: '2026-10-31' });
		expect(report.total).toBe(4);
		expect(report.period!.undated).toBe(1);
		expect(report.grades!.overall).toEqual({
			current: { value: null, n: 0 },
			previous: { value: 19 / 3, n: 3 },
			change: null
		});
		expect(report.points!.map((point) => point.id)).toEqual(['e1', 'e2', 'e3']);
		expect(build({ to: '2026-09-30' }).points!.map((point) => point.id)).toEqual(['e1', 'e2']);
	});

	it('applies the discipline to both seasons and to every development point', () => {
		const report = build({ discipline: 'outdoor' });
		expect(report.total).toBe(6);
		expect(report.period!.unknownDiscipline).toBe(1);
		expect(report.grades!.overall.current).toEqual({ value: 7.05, n: 2 });
		expect(report.grades!.overall.change).toBeNull();
		// e2 has no linked match, so no discipline.
		expect(report.points!.map((point) => point.id)).toEqual(['e1', 'e3']);
		expect(build({ discipline: 'indoor' }).points).toEqual([]);
	});

	it('gives no number for a season without matches, never 0', () => {
		const report = build({ season: '2030-2031' });
		expect(report.total).toBe(0);
		expect(report.grades!.overall.current).toEqual({ value: null, n: 0 });
		expect(report.grades!.sources).toEqual([]);
		expect(report.cards!.overall).toMatchObject({ known: 0, average: null, max: null });
		expect(report.summary!.overall.current.value).toBeNull();
	});

	it('returns every row of a long list', () => {
		const many = Array.from({ length: 13 }, (_, i) => now({ competitionName: `Competitie ${i}` }));
		const report = buildReport({ ...data, matches: many }, query());
		expect(report.matches!.competitions).toHaveLength(13);
	});

	it('holds only the chosen sections', () => {
		const report = build({ sections: ['cards'] });
		expect(report.cards).toBeDefined();
		for (const section of REPORT_SECTIONS.filter((key) => key !== 'cards')) {
			expect(report[section], section).toBeUndefined();
		}
	});
});

describe('quotes and names', () => {
	const quotes = ['QUOTE-coach', 'QUOTE-toernooi', 'PUNT-coach', 'TIP-collega', 'TOP-coach'];
	const names = ['Carla Coach', 'Cor Coachman', 'Piet Collega'];
	const never = ['Paul Partner', 'Testteam Rood', 'Testteam Blauw'];
	const found = (values: Partial<ReportQuery>, wanted: string[]) => {
		const json = JSON.stringify(build(values));
		return wanted.filter((text) => json.includes(text));
	};

	it('leaves both out by default, keeping the own points', () => {
		expect(found({}, [...quotes, ...names, ...never])).toEqual([]);
		expect(found({}, ['PUNT-zelf', 'PUNT-klaar'])).toHaveLength(2);
		expect(build().points![0].text).toBeNull();
		expect(build().summary!.quotes).toBeNull();
	});

	it('adds no names with quotes alone', () => {
		expect(found({ quotes: true }, quotes)).toEqual(quotes);
		expect(found({ quotes: true }, [...names, ...never])).toEqual([]);
	});

	it('keys the form remarks without a match id', () => {
		const { formNotes } = build({ quotes: true }).summary!.quotes!;
		expect(formNotes.map((note) => note.key)).toEqual(['0', '1']);
	});

	it('adds no quotes with names alone', () => {
		expect(found({ names: true }, quotes)).toEqual([]);
		expect(found({ names: true }, names)).toEqual(['Cor Coachman']);
		expect(found({ names: true }, never)).toEqual([]);
	});

	it('names authors, coaches and from-names with both, never colleagues or teams', () => {
		expect(found({ quotes: true, names: true }, names)).toEqual(names);
		expect(found({ quotes: true, names: true }, never)).toEqual([]);
	});
});
