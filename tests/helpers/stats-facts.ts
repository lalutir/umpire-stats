// Builds the plain facts the statistics functions take. All names are fictional.

import type { GradeSource } from '../../src/lib/enums';
import type { MatchFact, TeamRef } from '../../src/lib/server/stats/types';

let counter = 0;

export function team(name: string, club = name): TeamRef {
	return { key: `team:${name}`, name, clubKey: club.toLowerCase(), clubName: club };
}

export const grades = (values: Partial<Record<GradeSource, number>>): MatchFact['grades'] =>
	Object.entries(values).map(([source, score10]) => ({ source: source as GradeSource, score10 }));

export const cards = (green: number | null, yellow: number | null, red: number | null) => ({
	green,
	yellow,
	red
});

/** A national match of which nothing is known but what is passed. */
export function fact(values: Partial<MatchFact> = {}): MatchFact {
	counter += 1;
	return {
		id: `m${String(counter).padStart(4, '0')}`,
		seasonId: 's1',
		season: '2025-2026',
		scope: 'national',
		discipline: null,
		date: null,
		classLabel: null,
		competitionName: null,
		category: null,
		home: null,
		away: null,
		homeScore: null,
		awayScore: null,
		cards: cards(null, null, null),
		partner: null,
		grades: [],
		shootout: false,
		...values
	};
}
