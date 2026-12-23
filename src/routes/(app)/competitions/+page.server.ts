import { redirect } from '@sveltejs/kit';
import { competitionForm } from '$lib/competition-form';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { createCompetition, levelSuggestions, listCompetitions } from '$lib/server/db/competitions';
import { listSeasons } from '$lib/server/db/seasons';
import { isOwner } from '$lib/server/import/http';
import { submit } from '$lib/server/manage';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const { db } = getAuthContext();
	const wanted = url.searchParams.get('season');
	const season = isUuidV7(wanted) ? wanted : '';
	return {
		season,
		seasons: listSeasons(db),
		competitions: listCompetitions(db, season || undefined),
		levels: levelSuggestions(db),
		created: url.searchParams.get('done') === 'created'
	};
};

export const actions: Actions = {
	create: (event) =>
		submit(event, 'create', competitionForm, (context, data) => {
			createCompetition(context, data);
			return `/competitions?season=${data.season}&done=created`;
		})
};
