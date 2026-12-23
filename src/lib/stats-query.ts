// The query strings of the statistics section. Two kinds of keys, so they combine with AND:
// the global filters, and the drill-down keys that narrow to the matches behind one number.
// The match list reads the drill-down only together with `stat=1`. Client-safe.

import {
	DISCIPLINES,
	GRADE_SOURCES,
	MATCH_SCOPES,
	type Discipline,
	type GradeSource,
	type MatchScope
} from './enums';
import { isUuidV7 } from './uuid';

/** The value of a row for matches where that property is not known. */
export const UNKNOWN = 'unknown';

/** O8 to O29, the adult groups, and unknown. See stats/class-level.ts. */
const CLASS_GROUP = /^(O([1-9]|[12][0-9])|Heren|Dames|Master|unknown)$/;

export const SIDES = ['home', 'away'] as const;
export type Side = (typeof SIDES)[number];

export const HAS = ['teams', 'score', 'shootout', 'cards', 'grade', 'comp', 'partner'] as const;
export type Has = (typeof HAS)[number];

export const CARD_STATES = ['none', 'any', 'green', 'yellow', 'red'] as const;
export type CardState = (typeof CARD_STATES)[number];

export interface StatsFilter {
	season?: string;
	discipline?: Discipline;
	scope?: MatchScope;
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
	level?: string;
	partner?: string;
	/** Both together: the matches of one tournament. */
	tseason?: string;
	tcomp?: string;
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

/** Leaves the keys without a value out, so a parsed query holds only what it narrows by. */
function compact<T extends object>(value: T): T {
	return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** Reads the query string. A value that means nothing ('all' included) is dropped, never an error. */
export function parseStatsFilter(params: URLSearchParams): StatsFilter {
	return compact<StatsFilter>({
		season: id(params.get('season')),
		discipline: oneOf(DISCIPLINES, params.get('discipline')),
		scope: oneOf(MATCH_SCOPES, params.get('scope')),
		class: matching(CLASS_GROUP, params.get('class')),
		from: isoDate(params.get('from')),
		to: isoDate(params.get('to'))
	});
}

export function parseDrill(params: URLSearchParams): Drill {
	const scoreline = /^\d{1,3}-\d{1,3}$/;
	const maxcards = matching(/^\d{1,3}$/, params.get('maxcards'));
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
		maxcards: maxcards === undefined ? undefined : Number(maxcards),
		source: oneOf(GRADE_SOURCES, params.get('source')),
		comp: text(params.get('comp')),
		level: text(params.get('level')),
		partner: id(params.get('partner')),
		tseason: id(params.get('tseason')),
		tcomp: text(params.get('tcomp'))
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
