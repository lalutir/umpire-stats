// Which matches a filter or a drill-down selects. The statistics use the same predicates, so the
// match list behind a number holds exactly the matches that were counted.

import { FEEDBACK_ITEMS, type FeedbackSource } from '../../feedback-items';
import { normalizeName } from '../../names';
import { overallGrade } from '../../overall-grade';
import { formatLocalDateTime } from '../../time';
import {
	PAIR_SOURCES,
	STAT_ITEMS,
	UNKNOWN,
	type CardState,
	type Drill,
	type Has,
	type Missing,
	type Outcome,
	type Result,
	type Side,
	type StatItem,
	type StatsFilter
} from '../../stats-query';
import { classGroup, competitionKey, competitionLabel, levelKey } from './class-level';
import type { GradeFact, MatchFact, NoteFact, TeamRef } from './types';

/** The sides of a match with the key they count under: the team, or its club. */
export function sidesOf(fact: MatchFact, byClub: boolean) {
	const sides: { side: Side; key: string; name: string }[] = [];
	const add = (side: Side, ref: TeamRef | null) => {
		if (!ref) return;
		sides.push({
			side,
			key: byClub ? ref.clubKey : ref.key,
			name: byClub ? ref.clubName : ref.name
		});
	};
	add('home', fact.home);
	add('away', fact.away);
	return sides;
}

export function scoreline(fact: MatchFact): string | null {
	const { homeScore, awayScore } = fact;
	return homeScore === null || awayScore === null ? null : `${homeScore}-${awayScore}`;
}

/** Higher score first. */
export function normalisedScoreline(fact: MatchFact): string | null {
	const { homeScore, awayScore } = fact;
	if (homeScore === null || awayScore === null) return null;
	return `${Math.max(homeScore, awayScore)}-${Math.min(homeScore, awayScore)}`;
}

/** The cards of a match when all three counts are known. Unknown is not zero. */
export function knownCards(fact: MatchFact) {
	const { green, yellow, red } = fact.cards;
	if (green === null || yellow === null || red === null) return null;
	return { green, yellow, red, total: green + yellow + red };
}

/**
 * The item scores of a grade on the 10 scale (score / top score of the form x 10), so a 1 to 3 and a
 * 1 to 5 score are never averaged raw. Nothing without a known form version or item detail.
 */
export function itemValues(grade: GradeFact): Partial<Record<StatItem, number>> {
	const scores = grade.itemScores;
	if (!grade.formVersion || !scores || typeof scores !== 'object') return {};
	const top = grade.formVersion === 'v1_1to3' ? 3 : 5;
	let named: Record<string, unknown>;
	if (Array.isArray(scores)) {
		// An array has no names: it counts only when it has one score for every item of the form.
		const items = FEEDBACK_ITEMS[grade.source as FeedbackSource];
		if (!items || items.length !== scores.length) return {};
		named = Object.fromEntries(items.map((item, index) => [item, scores[index]]));
	} else {
		named = scores as Record<string, unknown>;
	}
	const values: Partial<Record<StatItem, number>> = {};
	for (const item of STAT_ITEMS) {
		const score = named[item];
		if (item === 'positionering' && grade.source !== 'coach') continue;
		if (typeof score === 'number' && score >= 1 && score <= top) {
			values[item] = (score / top) * 10;
		}
	}
	return values;
}

export const gradeOf = (fact: MatchFact, source: GradeFact['source']) =>
	fact.grades.find((grade) => grade.source === source);

export function overallOf(fact: MatchFact): number | null {
	return overallGrade(fact.grades.map((grade) => grade.score10));
}

/** The text an overall grade is compared by. */
export const overallKey = (value: number) => value.toFixed(4);

/** Where a dated match stands in date order. */
export const runKey = (fact: MatchFact) => `${fact.date}~${fact.id}`;

export const goalDifference = (fact: MatchFact): number | null =>
	scoreline(fact) === null ? null : Math.abs(fact.homeScore! - fact.awayScore!);

export function outcomeOf(fact: MatchFact): Outcome | null {
	if (scoreline(fact) === null) return null;
	if (fact.homeScore === fact.awayScore) return 'draw';
	return fact.homeScore! > fact.awayScore! ? 'home' : 'away';
}

/** The team grades of a match with a score, each with the result of the team that gave it. */
export function teamResults(fact: MatchFact): { result: Result; score10: number }[] {
	const outcome = outcomeOf(fact);
	if (!outcome) return [];
	return fact.grades
		.filter((grade) => grade.source === 'home_team' || grade.source === 'away_team')
		.map((grade) => {
			const side = grade.source === 'home_team' ? 'home' : 'away';
			const result = outcome === 'draw' ? 'drawn' : outcome === side ? 'won' : 'lost';
			return { result, score10: grade.score10 };
		});
}

export function coachKey(grade: GradeFact): string {
	return normalizeName(grade.author ?? '') || UNKNOWN;
}

/** Does this text contain the searched text? Without regard to case and spacing. */
export const textMatches = (body: string, text?: string): boolean =>
	!text || normalizeName(body).includes(normalizeName(text));

/** Is this a feedback note with this text, from this source? */
export function noteMatches(note: NoteFact, text?: string, source?: FeedbackSource): boolean {
	if (!note.body.trim() || note.source === 'other') return false;
	if (source && note.source !== source) return false;
	return textMatches(note.body, text);
}

/** 1 (Monday) to 7 (Sunday) of a stored local date. */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** The kick-off hour in Europe/Amsterdam. */
export const kickoffHour = (instant: string): number =>
	Number(formatLocalDateTime(instant).slice(-5, -3));

/** The two teams of a match in a fixed order, or null without both. */
export function pairingOf(fact: MatchFact): [TeamRef, TeamRef] | null {
	const { home, away } = fact;
	if (!home || !away || home.key === away.key) return null;
	return home.key < away.key ? [home, away] : [away, home];
}

export const categoryKey = (fact: MatchFact) => normalizeName(fact.category ?? '') || UNKNOWN;

export function isMissing(fact: MatchFact, what: Missing): boolean {
	switch (what) {
		case 'cards':
			return knownCards(fact) === null;
		case 'teams':
			return fact.home === null || fact.away === null;
		case 'colleague':
			return fact.partner === null;
		default:
			return !gradeOf(fact, what);
	}
}

function inCardState(fact: MatchFact, state: CardState): boolean {
	const cards = knownCards(fact);
	if (!cards) return false;
	if (state === 'none') return cards.total === 0;
	return cards[state === 'any' ? 'total' : state] > 0;
}

export function has(fact: MatchFact, what: Has): boolean {
	switch (what) {
		case 'teams':
			return fact.home !== null || fact.away !== null;
		case 'score':
			return scoreline(fact) !== null;
		case 'shootout':
			return fact.shootout && scoreline(fact) !== null;
		case 'cards':
			return knownCards(fact) !== null;
		case 'grade':
			return fact.grades.length > 0;
		case 'comp':
			return competitionLabel(fact) !== null;
		case 'partner':
			return fact.partner !== null;
		case 'items':
			return fact.grades.some((grade) => Object.keys(itemValues(grade)).length > 0);
		case 'date':
			return fact.date !== null;
		case 'trend':
			return fact.date !== null && fact.grades.length > 0;
		case 'kickoff':
			return !!fact.kickoffAt;
		case 'venue':
			return !!fact.venue;
		case 'coach':
			return !!gradeOf(fact, 'coach');
		case 'cardscore':
			return knownCards(fact) !== null && scoreline(fact) !== null;
		case 'round':
			return !!fact.round;
		case 'teamresult':
			return teamResults(fact).length > 0;
		case 'calibration':
			return !!gradeOf(fact, 'self') && PAIR_SOURCES.some((source) => gradeOf(fact, source));
		case 'note':
			return !!fact.notes?.some((note) => noteMatches(note));
		case 'bothteams':
			return pairingOf(fact) !== null;
	}
}

/** The item keys: an item of one source, or of both grades of a calibration pair. */
function hasItem(fact: MatchFact, { item, pair, source }: Drill): boolean {
	const scored = (grade: GradeFact) => itemValues(grade)[item!] !== undefined;
	if (pair) {
		return [gradeOf(fact, 'self'), gradeOf(fact, pair)].every((grade) => grade && scored(grade));
	}
	return fact.grades.some((grade) => (!source || grade.source === source) && scored(grade));
}

/** Is this a match of the international tournament with this name and season? */
export function inTournament(fact: MatchFact, seasonId: string, competition: string): boolean {
	return (
		fact.scope === 'international' &&
		fact.seasonId === seasonId &&
		fact.competitionName !== null &&
		normalizeName(fact.competitionName) === competition
	);
}

export function matchesFilter(fact: MatchFact, filter: StatsFilter): boolean {
	if (filter.season && fact.seasonId !== filter.season) return false;
	if (filter.discipline && fact.discipline !== filter.discipline) return false;
	if (filter.scope && (fact.competitionScope ?? fact.scope) !== filter.scope) return false;
	if (filter.class && classGroup(fact) !== filter.class) return false;
	if (filter.from && (fact.date === null || fact.date < filter.from)) return false;
	if (filter.to && (fact.date === null || fact.date > filter.to)) return false;
	return true;
}

export function matchesDrill(fact: MatchFact, drill: Drill): boolean {
	const onSide = (key: string, byClub: boolean) =>
		sidesOf(fact, byClub).some(
			(entry) => entry.key === key && (!drill.side || entry.side === drill.side)
		);
	if (drill.dseason && fact.seasonId !== drill.dseason) return false;
	if (drill.dclass && classGroup(fact) !== drill.dclass) return false;
	if (drill.ddiscipline && (fact.discipline ?? UNKNOWN) !== drill.ddiscipline) return false;
	if (drill.team && !onSide(drill.team, false)) return false;
	if (drill.club && !onSide(drill.club, true)) return false;
	if (drill.score && scoreline(fact) !== drill.score) return false;
	if (drill.norm && normalisedScoreline(fact) !== drill.norm) return false;
	if (drill.has && !has(fact, drill.has)) return false;
	if (drill.cards && !inCardState(fact, drill.cards)) return false;
	if (drill.maxcards !== undefined && knownCards(fact)?.total !== drill.maxcards) return false;
	if (drill.source && !fact.grades.some((grade) => grade.source === drill.source)) return false;
	if (drill.comp && competitionKey(fact) !== drill.comp) return false;
	if (drill.round && normalizeName(fact.round ?? '') !== drill.round) return false;
	if (drill.level && levelKey(fact) !== drill.level) return false;
	if (drill.partner && fact.partner?.id !== drill.partner) return false;
	if (drill.tseason && drill.tcomp && !inTournament(fact, drill.tseason, drill.tcomp)) return false;
	return matchesGradeDrill(fact, drill) && matchesContextDrill(fact, drill);
}

/** The keys of statistics 7 to 12, 18 and 20 about grades. */
function matchesGradeDrill(fact: MatchFact, drill: Drill): boolean {
	if (drill.pair && !(gradeOf(fact, 'self') && gradeOf(fact, drill.pair))) return false;
	if (drill.item && !hasItem(fact, drill)) return false;
	if (drill.result && !teamResults(fact).some((entry) => entry.result === drill.result)) {
		return false;
	}
	if (
		drill.coach &&
		!fact.grades.some((grade) => grade.source === 'coach' && coachKey(grade) === drill.coach)
	) {
		return false;
	}
	if (
		(drill.nq || drill.nsrc) &&
		!fact.notes?.some((note) => noteMatches(note, drill.nq, drill.nsrc))
	) {
		return false;
	}
	if (drill.overall) {
		const overall = overallOf(fact);
		if (overall === null || overallKey(overall) !== drill.overall) return false;
	}
	if (drill.missing && !isMissing(fact, drill.missing)) return false;
	return true;
}

/** The keys about goals, dates, places, teams and international matches. */
function matchesContextDrill(fact: MatchFact, drill: Drill): boolean {
	if (drill.dscope && fact.scope !== drill.dscope) return false;
	if (drill.diff !== undefined && goalDifference(fact) !== drill.diff) return false;
	if (drill.outcome && outcomeOf(fact) !== drill.outcome) return false;
	if (drill.month && fact.date?.slice(0, 7) !== drill.month) return false;
	if (drill.day && fact.date !== drill.day) return false;
	if (drill.weekday && (fact.date === null || weekdayOf(fact.date) !== drill.weekday)) return false;
	if (drill.hour !== undefined && (!fact.kickoffAt || kickoffHour(fact.kickoffAt) !== drill.hour)) {
		return false;
	}
	if (drill.venue && fact.venue?.key !== drill.venue) return false;
	if (drill.hall && normalizeName(fact.hall ?? '') !== drill.hall) return false;
	if (drill.vs1 && drill.vs2) {
		const keys = pairingOf(fact)?.map((team) => team.key);
		if (!keys?.includes(drill.vs1) || !keys.includes(drill.vs2)) return false;
	}
	if (drill.cat && categoryKey(fact) !== drill.cat) return false;
	if (drill.rfrom && (fact.date === null || runKey(fact) < drill.rfrom)) return false;
	if (drill.rto && (fact.date === null || runKey(fact) > drill.rto)) return false;
	return true;
}

/** The matches on a day with two or more of them. */
export function onBusyDays(facts: readonly MatchFact[]): MatchFact[] {
	const counts = new Map<string, number>();
	for (const { date } of facts) if (date) counts.set(date, (counts.get(date) ?? 0) + 1);
	return facts.filter((fact) => fact.date !== null && counts.get(fact.date)! > 1);
}

export function selectMatches(
	facts: readonly MatchFact[],
	filter: StatsFilter,
	drill: Drill = {}
): MatchFact[] {
	const selected = facts.filter((fact) => matchesFilter(fact, filter) && matchesDrill(fact, drill));
	// A property of the selection as a whole, so it applies after every other condition.
	return drill.days === 'multi' ? onBusyDays(selected) : selected;
}
