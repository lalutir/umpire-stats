import { redirect } from '@sveltejs/kit';
import { parseStatsFilter } from '$lib/stats-query';
import { getAuthContext } from '$lib/server/auth/context';
import { loadStatsFacts } from '$lib/server/db/stats-facts';
import { isOwner } from '$lib/server/import/http';
import { cardStats } from '$lib/server/stats/cards';
import { classGroup, compareClassGroups } from '$lib/server/stats/class-level';
import { colleagueStats } from '$lib/server/stats/colleagues';
import { competitionStats } from '$lib/server/stats/competitions';
import { selectMatches } from '$lib/server/stats/filters';
import { gradeStats } from '$lib/server/stats/grades';
import { scorelineStats } from '$lib/server/stats/scorelines';
import { teamStats } from '$lib/server/stats/teams';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const { db } = getAuthContext();
	const filter = parseStatsFilter(url.searchParams);
	const club = url.searchParams.get('club') === '1';
	const { matches, tournaments } = loadStatsFacts(db);
	const selected = selectMatches(matches, filter);
	// The choices are what the counted matches hold.
	const seasons = new Map(matches.map((fact) => [fact.seasonId, fact.season]));
	return {
		filter,
		club,
		total: selected.length,
		options: {
			seasons: [...seasons]
				.map(([value, label]) => ({ value, label }))
				.sort((a, b) => b.label.localeCompare(a.label)),
			classes: [...new Set(matches.map(classGroup))].sort(compareClassGroups)
		},
		teams: teamStats(selected, club),
		scorelines: scorelineStats(selected),
		cards: cardStats(selected),
		grades: gradeStats(selected, tournaments),
		competitions: competitionStats(selected),
		colleagues: colleagueStats(selected)
	};
};
