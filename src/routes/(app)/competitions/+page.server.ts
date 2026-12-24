import { redirect } from '@sveltejs/kit';
import { competitionForm } from '$lib/competition-form';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { createCompetition, levelSuggestions, listCompetitions } from '$lib/server/db/competitions';
import { listSeasons } from '$lib/server/db/seasons';
import { isOwner } from '$lib/server/import/http';
import { submit } from '$lib/server/manage';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const query = internalQuery(url.searchParams);
	const wanted = query.get('season');
	const season = isUuidV7(wanted) ? wanted : '';
	return {
		season,
		seasons: listSeasons(db),
		competitions: listCompetitions(db, season || undefined),
		levels: levelSuggestions(db),
		created: query.get('done') === 'created'
	};
};

export const actions: Actions = {
	[ACTION.create]: (event) =>
		submit(event, 'create', competitionForm, (context, data) => {
			createCompetition(context, data);
			return `/competitions?season=${data.season}&done=created`;
		})
};
