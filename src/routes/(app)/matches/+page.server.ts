import { redirect } from '@sveltejs/kit';
import { parseDrill, parseStatsFilter, statsSearch } from '$lib/stats-query';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { listFilterOptions, listMatchOverview, parseListQuery } from '$lib/server/db/match-list';
import { loadStatsFacts } from '$lib/server/db/stats-facts';
import { isOwner } from '$lib/server/import/http';
import { selectMatches } from '$lib/server/stats/filters';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const { db } = getAuthContext();
	const saved = url.searchParams.get('saved');
	// The matches behind a number of the statistics: the statistics' own predicates choose them, so
	// of the list's query string only the sorting counts.
	const selection = url.searchParams.get('stat') === '1';
	const params = selection
		? new URLSearchParams(
				[...url.searchParams].filter(([name]) => name === 'sort' || name === 'dir')
			)
		: url.searchParams;
	const query = parseListQuery(params);
	let matches = listMatchOverview(db, query);
	let statsQuery: string | null = null;
	if (selection) {
		const filter = parseStatsFilter(url.searchParams);
		const ids = new Set(
			selectMatches(loadStatsFacts(db).matches, filter, parseDrill(url.searchParams)).map(
				(fact) => fact.id
			)
		);
		matches = matches.filter((item) => ids.has(item.id));
		statsQuery = statsSearch(filter);
	}
	return {
		saved: isUuidV7(saved) ? saved : null,
		query,
		statsQuery,
		matches,
		options: listFilterOptions(db)
	};
};
