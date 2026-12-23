import { redirect } from '@sveltejs/kit';
import { getAuthContext } from '$lib/server/auth/context';
import { loadStatsSelection } from '$lib/server/db/stats-selection';
import { isOwner } from '$lib/server/import/http';
import { cardStats } from '$lib/server/stats/cards';
import { colleagueStats } from '$lib/server/stats/colleagues';
import { competitionStats } from '$lib/server/stats/competitions';
import { gradeStats } from '$lib/server/stats/grades';
import { scorelineStats } from '$lib/server/stats/scorelines';
import { teamStats } from '$lib/server/stats/teams';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const { db } = getAuthContext();
	const club = url.searchParams.get('club') === '1';
	const { filter, selected, tournaments, options } = loadStatsSelection(db, url.searchParams);
	return {
		filter,
		club,
		total: selected.length,
		options,
		teams: teamStats(selected, club),
		scorelines: scorelineStats(selected),
		cards: cardStats(selected),
		grades: gradeStats(selected, tournaments),
		competitions: competitionStats(selected),
		colleagues: colleagueStats(selected)
	};
};
