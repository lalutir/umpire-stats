import { loadMergePage, mergeAction } from '$lib/server/merge-page';
import { ACTION } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => loadMergePage('team', event);

export const actions: Actions = {
	[ACTION.merge]: (event) => mergeAction('team', event)
};
