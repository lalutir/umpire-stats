import { error, redirect } from '@sveltejs/kit';
import { getAuthContext } from '$lib/server/auth/context';
import { loadStatsSelection } from '$lib/server/db/stats-selection';
import { isOwner } from '$lib/server/import/http';
import { colleagueDetail } from '$lib/server/stats/colleague-detail';
import { isUuidV7 } from '$lib/uuid';
import { internalQuery, toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	if (!isUuidV7(params.id)) error(404);
	const { db } = getAuthContext();
	const query = internalQuery(url.searchParams);
	const { filter, matches, selected, options } = loadStatsSelection(db, query);
	// A colleague of no counted match has no page; filters that leave none say so on the page.
	const partner = matches.find((fact) => fact.partner?.id === params.id)?.partner;
	if (!partner) error(404);
	return {
		filter,
		options,
		partner,
		detail: colleagueDetail(selected, partner.id)
	};
};
