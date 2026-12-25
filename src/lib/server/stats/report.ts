// The season report (docs/STATISTICS.md, "Season report"): a selection of the statistics and the
// feedback summary for one season, to hand to someone else. Every number comes from the functions
// behind the statistics and feedback pages. Quotes and names are left out here, so what the owner
// did not choose never reaches the page.

import {
	GRADE_SOURCES,
	type Discipline,
	type FeedbackFrom,
	type FeedbackType,
	type PointStatus
} from '../../enums';
import { FEEDBACK_SOURCES, type FeedbackItem } from '../../feedback-items';
import { STAT_ITEMS, UNKNOWN, type StatsFilter } from '../../stats-query';
import { seasonLabelForDate } from '../../time';
import { cardStats } from './cards';
import { classGroup, levelLabel } from './class-level';
import { competitionStats } from './competitions';
import { coverage } from './common';
import { has, inTournament, selectMatches } from './filters';
import { gradeStats } from './grades';
import { internationalStats } from './international';
import { itemStats } from './items';
import { MIN_MATCHES, previousPeriod, summarise, type ManualEntry, type Measure } from './summary';
import type { MatchFact, Mean, TournamentFact, TournamentNoteFact } from './types';

export const REPORT_SECTIONS = [
	'period',
	'matches',
	'tournaments',
	'grades',
	'cards',
	'points',
	'summary'
] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

/** A typed feedback entry as the report needs it. */
export interface ReportEntry extends ManualEntry {
	fromKind: FeedbackFrom;
	fromName: string | null;
	item: FeedbackItem | null;
	pointStatus: PointStatus | null;
	text: string;
}

/** A tournament the owner recorded (docs/decisions/0016), with its live days and matches. */
export interface ReportTournament {
	id: string;
	name: string;
	/** The season label. */
	season: string;
	discipline: Discipline | null;
	/** Of the international competition it is linked to, as inTournament compares it. */
	competitionKey: string | null;
	days: readonly string[];
	matchIds: readonly string[];
}

export interface ReportData {
	matches: readonly MatchFact[];
	tournaments: readonly TournamentFact[];
	tournamentNotes: readonly TournamentNoteFact[];
	events: readonly ReportTournament[];
	entries: readonly ReportEntry[];
}

export interface ReportQuery {
	/** The season label, e.g. '2026-2027'. */
	season: string;
	discipline?: Discipline;
	from?: string;
	to?: string;
	sections: readonly ReportSection[];
	/** Include quoted feedback. */
	quotes: boolean;
	/** Include the names of note authors, coaches and typed 'from' names. */
	names: boolean;
}

/** This period next to the previous season; no change without enough matches on both sides. */
function compare(current: Mean, previous: Mean) {
	const enough = current.n >= MIN_MATCHES && previous.n >= MIN_MATCHES;
	return { current, previous, change: enough ? current.value! - previous.value! : null };
}

function periodPart(all: readonly MatchFact[], selected: MatchFact[], query: ReportQuery) {
	const { discipline, from, to } = query;
	const ranged = from !== undefined || to !== undefined;
	return {
		dates: coverage(selected, (fact) => has(fact, 'date')),
		competitions: coverage(selected, (fact) => has(fact, 'comp')),
		grades: coverage(selected, (fact) => has(fact, 'grade')),
		items: coverage(selected, (fact) => has(fact, 'items')),
		cards: coverage(selected, (fact) => has(fact, 'cards')),
		/** Matches a date range cannot place. */
		undated: ranged
			? selectMatches(all, { discipline }).filter((fact) => fact.date === null).length
			: 0,
		/** Matches the discipline filter cannot place. */
		unknownDiscipline: discipline
			? selectMatches(all, { from, to }).filter((fact) => fact.discipline === null).length
			: 0
	};
}

function matchesPart(selected: MatchFact[]) {
	const stats = competitionStats(selected);
	const disciplines = (['outdoor', 'indoor', UNKNOWN] as const)
		.map((key) => ({
			key,
			count: selected.filter((fact) => (fact.discipline ?? UNKNOWN) === key).length
		}))
		.filter((row) => row.count > 0);
	return {
		disciplines,
		competitions: stats.competitions,
		levels: stats.levels,
		groups: stats.groups,
		coverage: {
			discipline: coverage(selected, (fact) => fact.discipline !== null),
			competition: stats.coverage,
			level: coverage(selected, (fact) => levelLabel(fact) !== null),
			group: coverage(selected, (fact) => classGroup(fact) !== UNKNOWN)
		}
	};
}

interface TournamentGroup {
	key: string;
	name: string;
	/** The recorded days within the period. */
	days: string[];
	matches: MatchFact[];
	score10: number | null;
}

/**
 * The recorded tournaments of the season, plus per competition the international matches that are
 * not linked to one. The grade of an international tournament is the statistics page's, once.
 */
function tournamentsPart(query: ReportQuery, selected: MatchFact[], data: ReportData) {
	const { season, discipline, from, to } = query;
	const events = data.events.filter((event) => event.season === season);
	const groups: (TournamentGroup & { competitionKey: string | null })[] = events.map((event) => {
		const ids = new Set(event.matchIds);
		// A day without a counted match follows the tournament's own discipline.
		const ofKind = !discipline || event.discipline === discipline;
		return {
			key: event.id,
			name: event.name,
			competitionKey: event.competitionKey,
			days: ofKind ? event.days.filter((day) => (!from || day >= from) && (!to || day <= to)) : [],
			matches: selected.filter((fact) => ids.has(fact.id)),
			score10: null
		};
	});

	const linked = new Set(events.flatMap((event) => event.matchIds));
	for (const row of internationalStats(selected, data.tournaments).tournaments) {
		const ofRow = (fact: MatchFact) => inTournament(fact, row.seasonId, row.competitionKey);
		const unlinked = selected.filter((fact) => !linked.has(fact.id) && ofRow(fact));
		// The tournament of this competition; else the only one that holds all its matches.
		const holders = groups.filter((group) => group.matches.some(ofRow));
		const owner =
			groups.find((group) => group.competitionKey === row.competitionKey) ??
			(unlinked.length === 0 && holders.length === 1 && holders[0].score10 === null
				? holders[0]
				: undefined);
		if (owner) {
			owner.matches.push(...unlinked);
			owner.score10 = row.score10;
		} else {
			groups.push({
				key: `${row.seasonId} ${row.competitionKey}`,
				name: row.competition,
				competitionKey: row.competitionKey,
				days: [],
				matches: unlinked,
				score10: row.score10
			});
		}
	}

	const rows = groups
		.filter((group) => group.matches.length + group.days.length > 0 || group.score10 !== null)
		.map((group) => {
			const dates = group.matches.flatMap((fact) => fact.date ?? []);
			const days = [...new Set([...group.days, ...dates])].sort();
			return {
				key: group.key,
				name: group.name,
				first: days[0] ?? '',
				count: group.matches.length,
				days: days.length,
				dated: dates.length,
				score10: group.score10
			};
		})
		.sort((a, b) => a.first.localeCompare(b.first) || a.name.localeCompare(b.name, 'nl'));
	const sum = (value: (row: (typeof rows)[number]) => number) =>
		rows.reduce((total, row) => total + value(row), 0);
	const matched = sum((row) => row.count);
	return {
		rows,
		days: sum((row) => row.days),
		coverage: {
			/** International and linked matches of which the tournament is known. */
			tournament: {
				covered: matched,
				total: selected.filter((fact) => fact.scope === 'international' || linked.has(fact.id))
					.length
			},
			date: { covered: sum((row) => row.dated), total: matched }
		}
	};
}

/** Tournament grades are no match grades: they are not passed on, so no average holds them. */
function gradesPart(selected: MatchFact[], previous: MatchFact[]) {
	const now = gradeStats(selected, []);
	const before = gradeStats(previous, []);
	const items = itemStats(selected);
	const itemsBefore = itemStats(previous);
	const noData: Mean = { value: null, n: 0 };
	return {
		overall: compare(now.overall, before.overall),
		sources: GRADE_SOURCES.filter(
			(source) => now.sources[source].n > 0 || before.sources[source].n > 0
		).map((source) => ({ source, ...compare(now.sources[source], before.sources[source]) })),
		items: STAT_ITEMS.flatMap((item) => {
			const current = items.rows.find((row) => row.item === item);
			const earlier = itemsBefore.rows.find((row) => row.item === item);
			return FEEDBACK_SOURCES.map((source) => ({
				item,
				source,
				...compare(current?.sources[source] ?? noData, earlier?.sources[source] ?? noData)
			})).filter((row) => row.current.n > 0 || row.previous.n > 0);
		}),
		coverage: { grades: now.coverage, items: items.coverage }
	};
}

function cardsPart(selected: MatchFact[]) {
	const { overall, coverage } = cardStats(selected);
	return { overall, coverage };
}

/** Open points of every period, finished ones of this period. */
function pointsPart(query: ReportQuery, entries: readonly ReportEntry[]) {
	const { season, discipline, from, to, quotes, names } = query;
	const inPeriod = (date: string) =>
		seasonLabelForDate(date) === season && (!from || date >= from) && (!to || date <= to);
	const order: PointStatus[] = ['open', 'in_progress', 'done'];
	return entries
		.filter(
			(entry) =>
				entry.pointStatus !== null &&
				(!discipline || entry.discipline === discipline) &&
				(entry.pointStatus !== 'done' || inPeriod(entry.entryDate))
		)
		.sort(
			(a, b) =>
				order.indexOf(a.pointStatus!) - order.indexOf(b.pointStatus!) ||
				a.entryDate.localeCompare(b.entryDate) ||
				a.id.localeCompare(b.id)
		)
		.map((entry) => ({
			id: entry.id,
			date: entry.entryDate,
			status: entry.pointStatus!,
			from: entry.fromKind,
			fromName: names ? entry.fromName : null,
			item: entry.item,
			// What someone else said is a quote.
			text: quotes || entry.fromKind === 'self' ? entry.text : null
		}));
}

const plain = ({ value, n }: Measure) => ({ value, n });

function summaryPart(query: ReportQuery, facts: MatchFact[], data: ReportData, total: number) {
	const { season, discipline, from, to, quotes, names } = query;
	const entries = data.entries.filter(
		(entry) => (!from || entry.entryDate >= from) && (!to || entry.entryDate <= to)
	);
	const summary = summarise(
		facts,
		entries,
		{ period: { kind: 'season', season }, discipline },
		data.tournamentNotes
	);
	const quoted = (entry: ReportEntry) => ({
		id: entry.id,
		date: entry.entryDate,
		type: entry.type as FeedbackType,
		from: entry.fromKind,
		fromName: names ? entry.fromName : null,
		item: entry.item,
		text: entry.text
	});
	const covered = (ids: string[]) => ({ covered: ids.length, total });
	return {
		overall: {
			current: plain(summary.overall.current),
			previous: plain(summary.overall.previous),
			change: summary.overall.change
		},
		items: summary.items.map((row) => ({
			item: row.item,
			current: plain(row.current),
			previous: plain(row.previous),
			self: plain(row.self),
			change: row.change
		})),
		extremes: summary.extremes,
		selfMinus: summary.selfMinus.map(({ source, value, n }) => ({ source, value, n })),
		coverage: {
			grades: covered(summary.coverage.grades),
			items: covered(summary.coverage.items),
			notes: covered(summary.coverage.notes)
		},
		counts: summary.counts,
		// A match is never named here: its teams and colleague stay out of the report.
		quotes: quotes
			? {
					formNotes: summary.formNotes.map((note, index) => ({
						// The summary's own key holds the match id.
						key: String(index),
						source: note.source,
						author: names ? note.author : null,
						date: note.date,
						tournament: note.source === 'tournament' ? note.match : null,
						text: note.note
					})),
					tops: summary.tops.map(quoted),
					tips: summary.tips.map(quoted)
				}
			: null
	};
}

export function buildReport(data: ReportData, query: ReportQuery) {
	const { season, discipline, from, to } = query;
	const before = previousPeriod({ kind: 'season', season });
	const previousSeason = before.kind === 'season' ? before.season : '';
	const filter: StatsFilter = { discipline, from, to };
	const ofSeason = data.matches.filter((fact) => fact.season === season);
	const selected = selectMatches(ofSeason, filter);
	// The whole previous season: a date range narrows only this period.
	const previous = selectMatches(
		data.matches.filter((fact) => fact.season === previousSeason),
		{ discipline }
	);
	const part = <T>(section: ReportSection, build: () => T): T | undefined =>
		query.sections.includes(section) ? build() : undefined;
	return {
		season,
		previousSeason,
		total: selected.length,
		period: part('period', () => periodPart(ofSeason, selected, query)),
		matches: part('matches', () => matchesPart(selected)),
		tournaments: part('tournaments', () => tournamentsPart(query, selected, data)),
		grades: part('grades', () => gradesPart(selected, previous)),
		cards: part('cards', () => cardsPart(selected)),
		points: part('points', () => pointsPart(query, data.entries)),
		summary: part('summary', () =>
			summaryPart(query, [...selected, ...previous], data, selected.length)
		)
	};
}

export type Report = ReturnType<typeof buildReport>;
