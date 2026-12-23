import { loadMergePage, mergeAction } from '$lib/server/merge-page';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => loadMergePage('team', event);

export const actions: Actions = { merge: (event) => mergeAction('team', event) };
