import { redirect } from '@sveltejs/kit';
import { internalQuery, toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.level !== 'full') redirect(303, toPublic('/login'));
	// set by the download route when the ZIP could not be prepared
	return { failed: internalQuery(url.searchParams).has('failed') };
};
