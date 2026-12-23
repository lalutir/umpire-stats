// The match list behind every linked number of the statistics page. The page and the drill-down
// test use these builders, so a link that selects the wrong matches fails the test. Client-safe.

import type { CardSummary } from './server/stats/cards';
import type { GradeSource } from './enums';
import { drillSearch, type Drill, type StatsFilter } from './stats-query';

export const statLink = drillSearch;

export function teamLinks(filter: StatsFilter, key: string, byClub: boolean) {
	const base: Drill = byClub ? { club: key } : { team: key };
	return {
		count: statLink(filter, base),
		home: statLink(filter, { ...base, side: 'home' }),
		away: statLink(filter, { ...base, side: 'away' }),
		average: statLink(filter, { ...base, has: 'grade' })
	};
}

export function scoreLinks(filter: StatsFilter, kind: 'score' | 'norm', score: string) {
	const base: Drill = { [kind]: score };
	return {
		count: statLink(filter, base),
		shootouts: statLink(filter, { ...base, has: 'shootout' })
	};
}

/** `group` is {} for all matches, or one season or class group. */
export function cardLinks(filter: StatsFilter, group: Drill, summary: CardSummary) {
	const link = (drill: Drill) => statLink(filter, { ...group, ...drill });
	return {
		known: link({ has: 'cards' }),
		green: link({ cards: 'green' }),
		yellow: link({ cards: 'yellow' }),
		red: link({ cards: 'red' }),
		total: link({ cards: 'any' }),
		average: link({ has: 'cards' }),
		max: link({ maxcards: summary.max ?? 0 }),
		none: link({ cards: 'none' })
	};
}

/** `group` is {} for all matches, or one season, class group or discipline. */
export function gradeLinks(filter: StatsFilter, group: Drill = {}) {
	return {
		overall: statLink(filter, { ...group, has: 'grade' }),
		source: (source: GradeSource) => statLink(filter, { ...group, source })
	};
}

export function tournamentLink(filter: StatsFilter, seasonId: string, competitionKey: string) {
	return statLink(filter, { tseason: seasonId, tcomp: competitionKey });
}

export function colleagueLinks(filter: StatsFilter, partner: string) {
	return {
		count: statLink(filter, { partner }),
		average: statLink(filter, { partner, has: 'grade' }),
		given: statLink(filter, { partner, source: 'partner' })
	};
}
