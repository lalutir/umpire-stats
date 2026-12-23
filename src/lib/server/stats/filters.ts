// Which matches a filter or a drill-down selects. The statistics use the same predicates, so the
// match list behind a number holds exactly the matches that were counted.

import { normalizeName } from '../../names';
import {
	UNKNOWN,
	type CardState,
	type Drill,
	type Has,
	type Side,
	type StatsFilter
} from '../../stats-query';
import { classGroup, competitionKey, competitionLabel, levelKey } from './class-level';
import type { MatchFact, TeamRef } from './types';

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
	}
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
	if (filter.scope && fact.scope !== filter.scope) return false;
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
	if (drill.level && levelKey(fact) !== drill.level) return false;
	if (drill.partner && fact.partner?.id !== drill.partner) return false;
	if (drill.tseason && drill.tcomp && !inTournament(fact, drill.tseason, drill.tcomp)) return false;
	return true;
}

export function selectMatches(
	facts: readonly MatchFact[],
	filter: StatsFilter,
	drill: Drill = {}
): MatchFact[] {
	return facts.filter((fact) => matchesFilter(fact, filter) && matchesDrill(fact, drill));
}
