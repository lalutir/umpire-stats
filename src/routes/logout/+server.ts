import { redirect } from '@sveltejs/kit';
import { clientInfo } from '$lib/server/auth/client-info';
import { getAuthContext } from '$lib/server/auth/context';
import { methodNotAllowed } from '$lib/server/auth/handle';
import { logout } from '$lib/server/auth/login';
import { clearSessionCookie, SESSION_COOKIE_NAME } from '$lib/server/auth/session';
import { toPublic } from '$lib/urls';
import type { RequestHandler } from './$types';

// POST only (a GET handler would make logout a link that anything can trigger). Allowed in every
// session state, also half-authenticated ones, and idempotent: the session behind the cookie is
// revoked if there is one, the cookie is cleared, and the answer is always the same redirect.
export const POST: RequestHandler = (event) => {
	logout(getAuthContext(), {
		token: event.cookies.get(SESSION_COOKIE_NAME),
		client: clientInfo(event)
	});
	clearSessionCookie(event.cookies);
	redirect(303, toPublic('/login'));
};

export const fallback: RequestHandler = () => methodNotAllowed('POST');
