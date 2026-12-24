import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { competitionDetailsForm, competitionForm } from '$lib/competition-form';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import {
	getCompetition,
	levelSuggestions,
	setCompetitionArchived,
	updateCompetition
} from '$lib/server/db/competitions';
import { listSeasons } from '$lib/server/db/seasons';
import { isOwner } from '$lib/server/import/http';
import { submit } from '$lib/server/manage';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const DONE = ['saved', 'archived', 'unarchived'] as const;

function find(id: string) {
	const found = isUuidV7(id) ? getCompetition(getAuthContext().db, id) : null;
	if (!found) error(404);
	return found;
}

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	return {
		competition: find(params.id),
		seasons: listSeasons(db),
		levels: levelSuggestions(db),
		done: DONE.find((code) => code === internalQuery(url.searchParams).get('done')) ?? null
	};
};

function archive(event: RequestEvent, archived: boolean) {
	const done = archived ? 'archived' : 'unarchived';
	return submit(event, done, z.object({}), (context) => {
		setCompetitionArchived(context, find(event.params.id).id, archived);
		return `/competitions/${event.params.id}?done=${done}`;
	});
}

export const actions: Actions = {
	[ACTION.save]: (event) => {
		// A tournament posts no name, season or scope.
		const tournament = isOwner(event.locals) && find(event.params.id).scope === 'international';
		const schema = tournament ? competitionDetailsForm : competitionForm;
		return submit(event, 'save', schema, (context, data) => {
			updateCompetition(context, find(event.params.id).id, data);
			return `/competitions/${event.params.id}?done=saved`;
		});
	},
	[ACTION.archive]: (event) => archive(event, true),
	[ACTION.unarchive]: (event) => archive(event, false)
};
