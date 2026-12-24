import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.level !== 'full') redirect(303, '/login');
	// set by the download route when the ZIP could not be prepared
	return { failed: url.searchParams.has('failed') };
};
