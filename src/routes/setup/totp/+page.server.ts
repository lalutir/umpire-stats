import { fail, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { clientInfo } from '$lib/server/auth/client-info';
import { getAuthContext } from '$lib/server/auth/context';
import { beginEnrolment, confirmEnrolment } from '$lib/server/auth/enrolment';
import { parseForm, readForm, totpCodeFormSchema } from '$lib/server/auth/schemas';
import { SESSION_COOKIE_NAME, setSessionCookie } from '$lib/server/auth/session';
import { getLiveUser } from '$lib/server/auth/users';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

// Forced TOTP setup. The guard lets only a session that has passed the password step but has no
// TOTP yet reach this page; the checks here are a second line of defence.
export const load: PageServerLoad = ({ locals }) => {
	if (locals.level === 'full') redirect(303, toPublic('/'));
	if (locals.level !== 'enrol' || !locals.user) redirect(303, toPublic('/login'));

	const ctx = getAuthContext();
	// After a successful confirmation this load runs once more for the POST response, which shows
	// the recovery codes. TOTP is enabled by then, so there is no secret left to offer.
	const row = getLiveUser(ctx.db, locals.user.id);
	if (!row || row.totpEnabled === 1) return { offer: null };
	return { offer: beginEnrolment(ctx, locals.user) };
};

export const actions: Actions = {
	[ACTION.confirm]: async (event) => {
		const { locals, cookies, request } = event;
		if (locals.level !== 'enrol' || !locals.user) redirect(303, toPublic('/login'));

		const input = parseForm(totpCodeFormSchema, await readForm(request));
		if (!input) return fail(400, { message: nl.setup.failed });

		const result = await confirmEnrolment(getAuthContext(), {
			user: locals.user,
			presentedToken: cookies.get(SESSION_COOKIE_NAME),
			code: input.code,
			client: clientInfo(event)
		});
		if (!result.ok) return fail(401, { message: nl.setup.failed });

		setSessionCookie(cookies, result.session);
		// The recovery codes exist in this response only; they are not stored in plaintext.
		return { recoveryCodes: result.recoveryCodes };
	}
};
