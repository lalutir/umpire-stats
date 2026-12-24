import { redirect } from '@sveltejs/kit';
import { parseDrill, parseStatsFilter, statsSearch } from '$lib/stats-query';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { listFilterOptions, listMatchOverview, parseListQuery } from '$lib/server/db/match-list';
import { loadStatsFacts } from '$lib/server/db/stats-facts';
import { isOwner } from '$lib/server/import/http';
import { selectMatches } from '$lib/server/stats/filters';
import { internalQuery, toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const search = internalQuery(url.searchParams);
	const saved = search.get('saved');
	// The matches behind a number of the statistics: the statistics' own predicates choose them, so
	// of the list's query string only the sorting counts.
	const selection = search.get('stat') === '1';
	const params = selection
		? new URLSearchParams([...search].filter(([name]) => name === 'sort' || name === 'dir'))
		: search;
	const query = parseListQuery(params);
	let matches = listMatchOverview(db, query);
	let statsQuery: string | null = null;
	if (selection) {
		const filter = parseStatsFilter(search);
		const ids = new Set(
			selectMatches(loadStatsFacts(db).matches, filter, parseDrill(search)).map((fact) => fact.id)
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
