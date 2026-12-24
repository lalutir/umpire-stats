import { redirect } from '@sveltejs/kit';
import { loginLocation } from '$lib/server/auth/guard';
import { toPublic } from '$lib/urls';
import type { LayoutServerLoad } from './$types';

// Defence in depth: the guard in hooks.server.ts already refuses everything but a full session
// for these pages. If that ever changed, the app pages still would not render without one.
export const load: LayoutServerLoad = ({ locals, url }) => {
	if (locals.level === 'enrol') redirect(303, toPublic('/setup/totp'));
	if (locals.level !== 'full') redirect(303, loginLocation(url));
	return { email: locals.user?.email ?? '', userId: locals.user?.id ?? '' };
};
