// Statistic 21: tournaments, matches per country, competition and category, and the tournament
// grades over time.

import { normalizeName } from '../../names';
import { UNKNOWN } from '../../stats-query';
import { competitionKey, competitionLabel } from './class-level';
import { byName, coverage, labelledGroups, rankByCount, type Ranked } from './common';
import { categoryKey, has, sidesOf } from './filters';
import { gradeStats } from './grades';
import type { Coverage, MatchFact, TournamentFact } from './types';

export interface InternationalRow extends Ranked {
	key: string;
	label: string;
	count: number;
}

export interface Tournament {
	seasonId: string;
	season: string;
	competition: string;
	competitionKey: string;
	count: number;
	/** The one grade of the tournament, when given. */
	score10: number | null;
}

export function internationalStats(
	facts: readonly MatchFact[],
	tournaments: readonly TournamentFact[]
): {
	total: number;
	/** Oldest season first. */
	tournaments: Tournament[];
	countries: InternationalRow[];
	competitions: InternationalRow[];
	categories: InternationalRow[];
	/** Matches with a country. */
	coverage: Coverage;
} {
	const international = facts.filter((fact) => fact.scope === 'international');
	// The same choice of grade as statistic 4: the committee's first.
	const graded = gradeStats(international, tournaments).tournaments;
	const competitionOf = (fact: MatchFact) => normalizeName(fact.competitionName!);
	const named = international.filter((fact) => fact.competitionName !== null);
	const list = labelledGroups(
		named,
		(fact) => `${fact.seasonId} ${competitionOf(fact)}`,
		(fact) => fact.competitionName!
	)
		.map(({ label, matches }) => {
			const { seasonId, season } = matches[0];
			const tournament = competitionOf(matches[0]);
			const grade = graded.find(
				(row) => row.seasonId === seasonId && row.competitionKey === tournament
			);
			return {
				seasonId,
				season,
				competition: label,
				competitionKey: tournament,
				count: matches.length,
				score10: grade?.score10 ?? null
			};
		})
		.sort((a, b) => a.season.localeCompare(b.season) || byName(a.competition, b.competition));
	const rows = (key: (fact: MatchFact) => string, label: (fact: MatchFact) => string) =>
		rankByCount(
			labelledGroups(international, key, label).map(({ matches, ...group }) => ({
				...group,
				count: matches.length
			})),
			(row) => row.label
		);
	// A match counts for both its countries.
	const sides = international.flatMap((fact) =>
		sidesOf(fact, false).map((side) => ({ ...side, id: fact.id }))
	);
	const countries = [...new Set(sides.map((side) => side.key))].map((key) => {
		const of = sides.filter((side) => side.key === key);
		return { key, label: of[0].name, count: new Set(of.map((side) => side.id)).size };
	});
	return {
		total: international.length,
		tournaments: list,
		countries: rankByCount(countries, (row) => row.label),
		competitions: rows(competitionKey, (fact) => competitionLabel(fact) ?? UNKNOWN),
		categories: rows(categoryKey, (fact) => fact.category?.trim() || UNKNOWN),
		coverage: coverage(international, (fact) => has(fact, 'teams'))
	};
}
