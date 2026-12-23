// The query strings of the statistics section. Two kinds of keys, so they combine with AND:
// the global filters, and the drill-down keys that narrow to the matches behind one number.
// The match list reads the drill-down only together with `stat=1`. Client-safe.

import {
	COMPETITION_SCOPES,
	DISCIPLINES,
	GRADE_SOURCES,
	MATCH_SCOPES,
	type CompetitionScope,
	type Discipline,
	type GradeSource,
	type MatchScope
} from './enums';
import { FEEDBACK_ITEMS, FEEDBACK_SOURCES, type FeedbackSource } from './feedback-items';
import { isUuidV7 } from './uuid';

/** The value of a row for matches where that property is not known. */
export const UNKNOWN = 'unknown';

/** O8 to O29, the adult groups, and unknown. See stats/class-level.ts. */
const CLASS_GROUP = /^(O([1-9]|[12][0-9])|Heren|Dames|Master|unknown)$/;

export const SIDES = ['home', 'away'] as const;
export type Side = (typeof SIDES)[number];

export const HAS = [
	'teams',
	'score',
	'shootout',
	'cards',
	'grade',
	'comp',
	'partner',
	'items',
	'date',
	/** A date and a grade: what the grade trend can place in time. */
	'trend',
	'kickoff',
	'venue',
	'coach',
	'cardscore',
	'teamresult',
	'calibration',
	'note',
	'bothteams',
	'round'
] as const;
export type Has = (typeof HAS)[number];

export const CARD_STATES = ['none', 'any', 'green', 'yellow', 'red'] as const;
export type CardState = (typeof CARD_STATES)[number];

/** The scored items of the forms; the 2026/27 partner form has one overall item of its own. */
export const STAT_ITEMS = [...FEEDBACK_ITEMS.coach, 'algeheel_beeld' as const];
export type StatItem = (typeof STAT_ITEMS)[number];

/** Who a self grade can be compared with. */
export const PAIR_SOURCES = ['coach', 'partner', 'home_team', 'away_team'] as const;
export type PairSource = (typeof PAIR_SOURCES)[number];

/** A match as the grading team saw it. */
export const RESULTS = ['won', 'drawn', 'lost'] as const;
export type Result = (typeof RESULTS)[number];

export const OUTCOMES = ['home', 'draw', 'away'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** 'colleague' is the partner umpire; 'partner' is the feedback form of that umpire. */
export const MISSING = ['cards', 'teams', 'colleague', ...FEEDBACK_SOURCES] as const;
export type Missing = (typeof MISSING)[number];

export interface StatsFilter {
	season?: string;
	discipline?: Discipline;
	/** The competition's scope; without a competition, the match's own (as in the match list). */
	scope?: CompetitionScope;
	/** Age or gender group. */
	class?: string;
	/** Inclusive, YYYY-MM-DD. */
	from?: string;
	to?: string;
}

export interface Drill {
	dseason?: string;
	dclass?: string;
	ddiscipline?: Discipline | typeof UNKNOWN;
	/** Team key: a team id, or 'c:' and a country. */
	team?: string;
	/** Narrows `team` or `club` to one side. */
	side?: Side;
	club?: string;
	/** 'home-away' as played. */
	score?: string;
	/** 'higher-lower'. */
	norm?: string;
	has?: Has;
	cards?: CardState;
	/** Exactly this many cards in total (the maximum of a group). */
	maxcards?: number;
	source?: GradeSource;
	comp?: string;
	/** Normalised name of a cup or championship round. */
	round?: string;
	level?: string;
	partner?: string;
	/** Both together: the matches of one tournament. */
	tseason?: string;
	tcomp?: string;
	dscope?: MatchScope;
	/** A scored item; with `source` of that source, with `pair` of both grades. */
	item?: StatItem;
	/** Matches with a self grade and a grade of this source. */
	pair?: PairSource;
	/** A team grade of a team that had this result. */
	result?: Result;
	/** Goal difference. */
	diff?: number;
	outcome?: Outcome;
	/** YYYY-MM. */
	month?: string;
	day?: string;
	/** Only days with two or more of the selected matches. */
	days?: 'multi';
	/** 1 (Monday) to 7. */
	weekday?: number;
	/** Kick-off hour in Europe/Amsterdam. */
	hour?: number;
	venue?: string;
	hall?: string;
	/** Both together: the two teams of a match, in either order. */
	vs1?: string;
	vs2?: string;
	/** Normalised name of the coach, or 'unknown'. */
	coach?: string;
	cat?: string;
	missing?: Missing;
	/** Text in a feedback note, and the source of that note. */
	nq?: string;
	nsrc?: FeedbackSource;
	/** The overall grade of the match with four decimals, so no float comparison is needed. */
	overall?: string;
	/** A run of matches in date order, both ends 'date~id' and inclusive. */
	rfrom?: string;
	rto?: string;
}

const MAX_TEXT = 200;

function oneOf<T extends string>(values: readonly T[], value: string | null): T | undefined {
	return values.find((candidate) => candidate === value);
}

function id(value: string | null): string | undefined {
	return isUuidV7(value) ? value : undefined;
}

function text(value: string | null): string | undefined {
	return value && value.length <= MAX_TEXT ? value : undefined;
}

function matching(pattern: RegExp, value: string | null): string | undefined {
	return value !== null && pattern.test(value) ? value : undefined;
}

function isoDate(value: string | null): string | undefined {
	if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
	const time = Date.parse(`${value}T00:00:00Z`);
	return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value) ? value : undefined;
}

function integer(value: string | null, min: number, max: number): number | undefined {
	const found = matching(/^\d{1,3}$/, value);
	if (found === undefined) return undefined;
	const number = Number(found);
	return number >= min && number <= max ? number : undefined;
}

function runBound(value: string | null): string | undefined {
	const [date, matchId, rest] = value?.split('~') ?? [];
	return rest === undefined && isoDate(date ?? null) && id(matchId ?? null) ? value! : undefined;
}

/** Leaves the keys without a value out, so a parsed query holds only what it narrows by. */
function compact<T extends object>(value: T): T {
	return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** Reads the query string. A value that means nothing ('all' included) is dropped, never an error. */
export function parseStatsFilter(params: URLSearchParams): StatsFilter {
	return compact<StatsFilter>({
		season: id(params.get('season')),
		discipline: oneOf(DISCIPLINES, params.get('discipline')),
		scope: oneOf(COMPETITION_SCOPES, params.get('scope')),
		class: matching(CLASS_GROUP, params.get('class')),
		from: isoDate(params.get('from')),
		to: isoDate(params.get('to'))
	});
}

export function parseDrill(params: URLSearchParams): Drill {
	const scoreline = /^\d{1,3}-\d{1,3}$/;
	return compact<Drill>({
		dseason: id(params.get('dseason')),
		dclass: matching(CLASS_GROUP, params.get('dclass')),
		ddiscipline: oneOf([...DISCIPLINES, UNKNOWN], params.get('ddiscipline')),
		team: text(params.get('team')),
		side: oneOf(SIDES, params.get('side')),
		club: text(params.get('club')),
		score: matching(scoreline, params.get('score')),
		norm: matching(scoreline, params.get('norm')),
		has: oneOf(HAS, params.get('has')),
		cards: oneOf(CARD_STATES, params.get('cards')),
		maxcards: integer(params.get('maxcards'), 0, 999),
		source: oneOf(GRADE_SOURCES, params.get('source')),
		comp: text(params.get('comp')),
		round: text(params.get('round')),
		level: text(params.get('level')),
		partner: id(params.get('partner')),
		tseason: id(params.get('tseason')),
		tcomp: text(params.get('tcomp')),
		dscope: oneOf(MATCH_SCOPES, params.get('dscope')),
		item: oneOf(STAT_ITEMS, params.get('item')),
		pair: oneOf(PAIR_SOURCES, params.get('pair')),
		result: oneOf(RESULTS, params.get('result')),
		diff: integer(params.get('diff'), 0, 999),
		outcome: oneOf(OUTCOMES, params.get('outcome')),
		month: matching(/^\d{4}-(0[1-9]|1[0-2])$/, params.get('month')),
		day: isoDate(params.get('day')),
		days: oneOf(['multi'] as const, params.get('days')),
		weekday: integer(params.get('weekday'), 1, 7),
		hour: integer(params.get('hour'), 0, 23),
		venue: text(params.get('venue')),
		hall: text(params.get('hall')),
		vs1: text(params.get('vs1')),
		vs2: text(params.get('vs2')),
		coach: text(params.get('coach')),
		cat: text(params.get('cat')),
		missing: oneOf(MISSING, params.get('missing')),
		nq: text(params.get('nq')),
		nsrc: oneOf(FEEDBACK_SOURCES, params.get('nsrc')),
		overall: matching(/^\d{1,2}\.\d{4}$/, params.get('overall')),
		rfrom: runBound(params.get('rfrom')),
		rto: runBound(params.get('rto'))
	});
}

function append(params: URLSearchParams, values: object): void {
	for (const [key, value] of Object.entries(values)) {
		if (value !== undefined) params.set(key, String(value));
	}
}

/** The query string (without '?') of a statistics view. */
export function statsSearch(filter: StatsFilter, extra: { club?: boolean } = {}): string {
	const params = new URLSearchParams();
	append(params, filter);
	if (extra.club) params.set('club', '1');
	return params.toString();
}

/** The query string (without '?') of the match list behind a number. */
export function drillSearch(filter: StatsFilter, drill: Drill = {}): string {
	const params = new URLSearchParams({ stat: '1' });
	append(params, filter);
	append(params, drill);
	return params.toString();
}
