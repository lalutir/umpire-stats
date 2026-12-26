// The automated feedback summary (docs/decisions/0015): counting and averaging only. No text is
// interpreted and no advice is generated. Grades and item scores come from matches, typed entries
// are only quoted and counted, never mixed into an average.

import type { Discipline, FeedbackType } from '../../enums';
import { FEEDBACK_ITEMS, type FeedbackItem } from '../../feedback-items';
import { PAIR_SOURCES, type PairSource } from '../../stats-query';
import { normalizeName } from '../../names';
import { seasonLabelForDate } from '../../time';
import { calibrationStats } from './calibration';
import { mean } from './common';
import { feedbackStats } from './feedback';
import { gradeOf, has, inTournament, itemValues, overallOf } from './filters';
import type { MatchFact, TournamentNoteFact } from './types';

/** Fewer matches than this behind a number: too little data, no conclusion. */
export const MIN_MATCHES = 3;
/** Fewer items than this with enough data: no strongest or weakest. */
export const MIN_ITEMS = 2;
/** How many form remarks, tops and tips are quoted. */
export const QUOTES = 5;

export type SummaryPeriod =
	{ kind: 'season'; season: string } | { kind: 'range'; from: string; to: string };

const DAY = 86_400_000;
const addDays = (date: string, days: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** The previous season, or the equally long range just before this one. */
export function previousPeriod(period: SummaryPeriod): SummaryPeriod {
	if (period.kind === 'season') {
		const start = Number(period.season.slice(0, 4)) - 1;
		return { kind: 'season', season: `${start}-${start + 1}` };
	}
	const days = (Date.parse(period.to) - Date.parse(period.from)) / DAY + 1;
	return { kind: 'range', from: addDays(period.from, -days), to: addDays(period.from, -1) };
}

/** A match belongs to its season; a range can only hold a match with a date. */
function matchInPeriod(fact: MatchFact, period: SummaryPeriod): boolean {
	if (period.kind === 'season') return fact.season === period.season;
	return fact.date !== null && fact.date >= period.from && fact.date <= period.to;
}

function dateInPeriod(date: string, period: SummaryPeriod): boolean {
	if (period.kind === 'season') return seasonLabelForDate(date) === period.season;
	return date >= period.from && date <= period.to;
}

/** A number with the matches it was counted over. */
export interface Measure {
	/** Null when fewer than MIN_MATCHES matches are behind it. */
	value: number | null;
	n: number;
	matchIds: string[];
}

function measure(facts: readonly MatchFact[], value: (fact: MatchFact) => number | null): Measure {
	const found = facts.flatMap((fact) => {
		const number = value(fact);
		return number === null ? [] : [{ id: fact.id, number }];
	});
	const n = found.length;
	return {
		value: n < MIN_MATCHES ? null : mean(found.map((entry) => entry.number)).value,
		n,
		matchIds: found.map((entry) => entry.id)
	};
}

/** The mean of one item over the grades of a match that are, or are not, the owner's own. */
const itemOfMatch = (item: FeedbackItem, own: boolean) => (fact: MatchFact) =>
	mean(
		fact.grades.flatMap((grade) => {
			if ((grade.source === 'self') !== own) return [];
			const value = itemValues(grade)[item];
			return value === undefined ? [] : [value];
		})
	).value;

const difference = (current: Measure, previous: Measure): number | null =>
	current.value === null || previous.value === null ? null : current.value - previous.value;

export interface SummaryItem {
	item: FeedbackItem;
	/** From others; the self scores are kept apart. */
	current: Measure;
	previous: Measure;
	self: Measure;
	change: number | null;
}

/** Items with the same mean at one decimal are tied; when all are the same, none is named. */
function extremes(items: readonly SummaryItem[]) {
	const rounded = items.flatMap(({ item, current }) =>
		current.value === null ? [] : [{ item, value: Math.round(current.value * 10) }]
	);
	const values = rounded.map((entry) => entry.value);
	if (rounded.length < MIN_ITEMS) return { state: 'too_little' as const };
	const top = Math.max(...values);
	const bottom = Math.min(...values);
	if (top === bottom) return { state: 'equal' as const };
	const at = (value: number) =>
		rounded.filter((entry) => entry.value === value).map((entry) => entry.item);
	return { state: 'named' as const, strongest: at(top), weakest: at(bottom) };
}

/** A typed entry as the summary needs it. */
export interface ManualEntry {
	id: string;
	entryDate: string;
	type: FeedbackType;
	/** The discipline of the linked match; null without a match or when unknown. */
	discipline: Discipline | null;
}

/**
 * The newest form remarks, each with the matches it belongs to: a tournament note has several. One
 * remark given to several matches (a tournament report does that) is quoted once, as the newest.
 */
function remarks(matches: readonly MatchFact[], tournamentNotes: readonly TournamentNoteFact[]) {
	const ofTournament = new Map(
		tournamentNotes.map((note) => {
			const competition = normalizeName(note.competitionName);
			const played = matches.filter((fact) => inTournament(fact, note.seasonId, competition));
			return [`${note.seasonId} ${competition}`, played.map((fact) => fact.id)];
		})
	);
	const entries = feedbackStats(matches, {}, tournamentNotes).entries.map((entry) => ({
		...entry,
		matchIds: entry.matchId === null ? ofTournament.get(entry.key)! : [entry.matchId]
	}));
	const quotes = new Map<string, (typeof entries)[number]>();
	for (const entry of entries) {
		// Tournament notes keep their own quote: each is headed by its tournament.
		const tournament = entry.matchId === null ? entry.key : null;
		const same = JSON.stringify([entry.source, entry.author, entry.note, tournament]);
		const quote = quotes.get(same);
		if (quote) quote.matchIds.push(...entry.matchIds);
		else quotes.set(same, entry);
	}
	return [...quotes.values()].slice(0, QUOTES);
}

export function summarise<T extends ManualEntry>(
	facts: readonly MatchFact[],
	manual: readonly T[],
	query: { period: SummaryPeriod; discipline?: Discipline },
	tournamentNotes: readonly TournamentNoteFact[] = []
) {
	const { period, discipline } = query;
	const previous = previousPeriod(period);
	const scoped = discipline ? facts.filter((fact) => fact.discipline === discipline) : facts;
	const matches = scoped.filter((fact) => matchInPeriod(fact, period));
	const before = scoped.filter((fact) => matchInPeriod(fact, previous));

	const items: SummaryItem[] = FEEDBACK_ITEMS.coach.map((item) => {
		const current = measure(matches, itemOfMatch(item, false));
		const earlier = measure(before, itemOfMatch(item, false));
		return {
			item,
			current,
			previous: earlier,
			self: measure(matches, itemOfMatch(item, true)),
			change: difference(current, earlier)
		};
	});

	const overall = measure(matches, overallOf);
	const overallBefore = measure(before, overallOf);

	const gaps = new Map(calibrationStats(matches).rows.map((row) => [row.source, row.gap]));
	const selfMinus: (Measure & { source: PairSource })[] = PAIR_SOURCES.map((source) => {
		const gap = gaps.get(source);
		const n = gap?.n ?? 0;
		return {
			source,
			value: n < MIN_MATCHES ? null : gap!.value,
			n,
			matchIds: matches
				.filter((fact) => gradeOf(fact, 'self') && gradeOf(fact, source))
				.map((fact) => fact.id)
		};
	});

	const covered = (what: 'grade' | 'items' | 'note') =>
		matches.filter((fact) => has(fact, what)).map((fact) => fact.id);

	const entries = manual
		.filter(
			(entry) =>
				dateInPeriod(entry.entryDate, period) && (!discipline || entry.discipline === discipline)
		)
		.sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id.localeCompare(a.id));
	const ofType = (type: FeedbackType) => entries.filter((entry) => entry.type === type);

	const formNotes = remarks(matches, tournamentNotes);

	return {
		period,
		previous,
		matches: matches.map((fact) => fact.id),
		/** Matches a range cannot place; 0 for a season. */
		undated: period.kind === 'range' ? scoped.filter((fact) => fact.date === null).length : 0,
		items,
		extremes: extremes(items),
		overall: {
			current: overall,
			previous: overallBefore,
			change: difference(overall, overallBefore)
		},
		selfMinus,
		coverage: { grades: covered('grade'), items: covered('items'), notes: covered('note') },
		formNotes,
		tops: ofType('top').slice(0, QUOTES),
		tips: ofType('tip').slice(0, QUOTES),
		counts: {
			top: ofType('top').length,
			tip: ofType('tip').length,
			remark: ofType('remark').length
		},
		entries
	};
}
