// What every statistics page starts from: the facts, the filter from the address, the matches it
// selects and the choices the filter form offers.

import { parseStatsFilter } from '../../stats-query';
import { classGroup, compareClassGroups } from '../stats/class-level';
import { selectMatches } from '../stats/filters';
import type { AppDatabase } from './client';
import { loadStatsFacts } from './stats-facts';

export function loadStatsSelection(db: AppDatabase, params: URLSearchParams) {
	const filter = parseStatsFilter(params);
	const { matches, tournaments, tournamentNotes } = loadStatsFacts(db);
	// The choices are what the counted matches hold.
	const seasons = new Map(matches.map((fact) => [fact.seasonId, fact.season]));
	return {
		filter,
		matches,
		tournaments,
		tournamentNotes,
		selected: selectMatches(matches, filter),
		options: {
			seasons: [...seasons]
				.map(([value, label]) => ({ value, label }))
				.sort((a, b) => b.label.localeCompare(a.label)),
			classes: [...new Set(matches.map(classGroup))].sort(compareClassGroups)
		}
	};
}
