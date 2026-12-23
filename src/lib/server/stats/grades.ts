// Statistic 4: average grades, and the tournament grades next to them. A tournament grade is one
// grade per tournament and season and never enters a match average.

import { GRADE_SOURCES, type GradeSource } from '../../enums';
import { normalizeName } from '../../names';
import { UNKNOWN } from '../../stats-query';
import {
	byName,
	classGroups,
	coverage,
	labelledGroups,
	overallMean,
	seasonGroups,
	sourceMean
} from './common';
import { has, inTournament } from './filters';
import type { Coverage, MatchFact, Mean, TournamentFact } from './types';

export interface GradeAverages {
	/** Mean of the overall grade of each match that has a grade. */
	overall: Mean;
	sources: Record<GradeSource, Mean>;
}

export interface GradeGroup extends GradeAverages {
	key: string;
	label: string;
}

export interface TournamentRow {
	seasonId: string;
	season: string;
	competition: string;
	/** Normalised competition name. */
	competitionKey: string;
	score10: number;
	/** Matches of the tournament among those that pass the filters. */
	matches: number;
}

function averages(facts: readonly MatchFact[]): GradeAverages {
	const sources = Object.fromEntries(
		GRADE_SOURCES.map((source) => [source, sourceMean(facts, source)])
	) as Record<GradeSource, Mean>;
	return { overall: overallMean(facts), sources };
}

/** One row per season and tournament, the committee's grade first, only with a counted match. */
function tournamentRows(
	facts: readonly MatchFact[],
	tournaments: readonly TournamentFact[]
): TournamentRow[] {
	const preferred = [...tournaments].sort(
		(a, b) =>
			Number(b.source === 'tournament_committee') - Number(a.source === 'tournament_committee')
	);
	const rows = new Map<string, TournamentRow>();
	for (const grade of preferred) {
		const competitionKey = normalizeName(grade.competitionName);
		const key = `${grade.seasonId} ${competitionKey}`;
		const matches = facts.filter((fact) =>
			inTournament(fact, grade.seasonId, competitionKey)
		).length;
		if (rows.has(key) || matches === 0) continue;
		rows.set(key, {
			seasonId: grade.seasonId,
			season: grade.season,
			competition: grade.competitionName,
			competitionKey,
			score10: grade.score10,
			matches
		});
	}
	return [...rows.values()].sort(
		(a, b) => b.season.localeCompare(a.season) || byName(a.competition, b.competition)
	);
}

export function gradeStats(
	facts: readonly MatchFact[],
	tournaments: readonly TournamentFact[]
): GradeAverages & {
	bySeason: GradeGroup[];
	byClass: GradeGroup[];
	byDiscipline: GradeGroup[];
	tournaments: TournamentRow[];
	coverage: Coverage;
} {
	const averaged = (groups: ReturnType<typeof seasonGroups>) =>
		groups.map(({ key, label, matches }) => ({ key, label, ...averages(matches) }));
	const discipline = (fact: MatchFact) => fact.discipline ?? UNKNOWN;
	return {
		...averages(facts),
		bySeason: averaged(seasonGroups(facts)),
		byClass: averaged(classGroups(facts)),
		byDiscipline: averaged(labelledGroups(facts, discipline, discipline)).sort((a, b) =>
			a.key.localeCompare(b.key)
		),
		tournaments: tournamentRows(facts, tournaments),
		coverage: coverage(facts, (fact) => has(fact, 'grade'))
	};
}
