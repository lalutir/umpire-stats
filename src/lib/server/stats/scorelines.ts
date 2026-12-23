// Statistic 2: how often each result occurred, as played and higher score first.

import { MAX_SCORE } from '../../match-form';
import { coverage, groupBy, rankByCount, type Ranked } from './common';
import { has, normalisedScoreline, scoreline } from './filters';
import type { Coverage, MatchFact } from './types';

export interface ScoreRow extends Ranked {
	score: string;
	count: number;
	shootouts: number;
}

export interface Scorelines {
	played: ScoreRow[];
	normalised: ScoreRow[];
	/** cells[home goals][away goals]: the as-played counts. Empty without any score.
	 * Ends at MAX_SCORE: an imported score is not bounded and would size the grid. */
	cells: number[][];
	shootouts: number;
	coverage: Coverage;
}

function rows(facts: readonly MatchFact[], key: (fact: MatchFact) => string): ScoreRow[] {
	const groups = [...groupBy(facts, key)].map(([score, matches]) => ({
		score,
		count: matches.length,
		shootouts: matches.filter((fact) => fact.shootout).length
	}));
	// Equal counts: lowest score first.
	return rankByCount(groups, (row) => row.score.replace(/\d+/g, (n) => n.padStart(3, '0')));
}

export function scorelineStats(facts: readonly MatchFact[]): Scorelines {
	const scored = facts.filter((fact) => has(fact, 'score'));
	const gridded = scored.filter((fact) => Math.max(fact.homeScore!, fact.awayScore!) <= MAX_SCORE);
	const size = Math.max(-1, ...gridded.flatMap((fact) => [fact.homeScore!, fact.awayScore!])) + 1;
	const cells = Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
	for (const fact of gridded) cells[fact.homeScore!][fact.awayScore!] += 1;
	return {
		played: rows(scored, (fact) => scoreline(fact)!),
		normalised: rows(scored, (fact) => normalisedScoreline(fact)!),
		cells,
		shootouts: scored.filter((fact) => fact.shootout).length,
		coverage: coverage(facts, (fact) => has(fact, 'score'))
	};
}
