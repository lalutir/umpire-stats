import { loadMergePage, mergeAction } from '$lib/server/merge-page';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => loadMergePage('venue', event);

export const actions: Actions = { merge: (event) => mergeAction('venue', event) };
