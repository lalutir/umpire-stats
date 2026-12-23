// Statistic 15: matches per venue and per hall or pitch.

import { normalizeName } from '../../names';
import { coverage, labelledGroups, rankByCount, type Ranked } from './common';
import { has } from './filters';
import type { Coverage, MatchFact } from './types';

export interface VenueRow extends Ranked {
	venue: string;
	/** Normalised hall or pitch; only on a hall row. */
	hall?: string;
	label: string;
	count: number;
}

export function venueStats(facts: readonly MatchFact[]): {
	venues: VenueRow[];
	halls: VenueRow[];
	coverage: Coverage;
} {
	const placed = facts.filter((fact) => has(fact, 'venue'));
	const venues = labelledGroups(
		placed,
		(fact) => fact.venue!.key,
		(fact) => fact.venue!.name
	).map(({ key, label, matches }) => ({ venue: key, label, count: matches.length }));
	const halls = labelledGroups(
		placed.filter((fact) => fact.hall),
		(fact) => JSON.stringify([fact.venue!.key, normalizeName(fact.hall!)]),
		(fact) => `${fact.venue!.name} [${fact.hall}]`
	).map(({ label, matches }) => ({
		venue: matches[0].venue!.key,
		hall: normalizeName(matches[0].hall!),
		label,
		count: matches.length
	}));
	return {
		venues: rankByCount(venues, (row) => row.label),
		halls: rankByCount(halls, (row) => row.label),
		coverage: coverage(facts, (fact) => has(fact, 'venue'))
	};
}
