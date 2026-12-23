import { redirect } from '@sveltejs/kit';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { listFilterOptions, listMatchOverview, parseListQuery } from '$lib/server/db/match-list';
import { isOwner } from '$lib/server/import/http';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const { db } = getAuthContext();
	const saved = url.searchParams.get('saved');
	const query = parseListQuery(url.searchParams);
	return {
		saved: isUuidV7(saved) ? saved : null,
		query,
		matches: listMatchOverview(db, query),
		options: listFilterOptions(db)
	};
};
