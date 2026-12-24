import { fail, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { clientInfo } from '$lib/server/auth/client-info';
import { getAuthContext } from '$lib/server/auth/context';
import { passwordStep, secondFactorStep } from '$lib/server/auth/login';
import { loginUrlFor, safeRedirect } from '$lib/server/auth/guard';
import {
	parseForm,
	passwordFormSchema,
	readForm,
	secondFactorFormSchema
} from '$lib/server/auth/schemas';
import {
	clearSessionCookie,
	SESSION_COOKIE_NAME,
	setSessionCookie
} from '$lib/server/auth/session';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url, cookies }) => {
	const redirectTo = safeRedirect(internalQuery(url.searchParams).get('redirectTo'));
	if (locals.level === 'full') redirect(303, redirectTo);
	if (locals.level === 'enrol') redirect(303, toPublic('/setup/totp'));
	if (locals.level === 'pending') return { step: 'second_factor' as const, redirectTo };

	// Anonymous: a cookie that is still here is stale (expired, revoked or unknown). Remove it.
	if (cookies.get(SESSION_COOKIE_NAME)) {
		clearSessionCookie(cookies);
	}
	return { step: 'password' as const, redirectTo };
};

/** Only a short, harmless echo of the email field is sent back to the form; never the password. */
function emailEcho(form: FormData): string {
	const value = form.get('email');
	return typeof value === 'string' ? value.trim().slice(0, 254) : '';
}

export const actions: Actions = {
	[ACTION.password]: async (event) => {
		const { request, cookies } = event;
		const form = await readForm(request);
		const input = parseForm(passwordFormSchema, form);
		if (!input) {
			return fail(400, {
				step: 'password' as const,
				email: emailEcho(form),
				message: nl.login.missingFields
			});
		}

		const result = await passwordStep(getAuthContext(), {
			email: input.email,
			password: input.password,
			presentedToken: cookies.get(SESSION_COOKIE_NAME),
			client: clientInfo(event)
		});
		// One answer, one status, for an unknown address, a wrong password and a locked account.
		if (!result.ok) {
			return fail(401, { step: 'password' as const, email: input.email, message: nl.login.failed });
		}

		setSessionCookie(cookies, result.session);
		if (result.next === 'enrol') redirect(303, toPublic('/setup/totp'));
		redirect(303, loginUrlFor(safeRedirect(input.redirectTo)));
	},

	[ACTION.code]: async (event) => {
		const { request, cookies } = event;
		const form = await readForm(request);
		const input = parseForm(secondFactorFormSchema, form);
		const redirectTo = safeRedirect(input?.redirectTo);
		if (!input) {
			return fail(400, {
				step: 'second_factor' as const,
				message: nl.login.secondFactor.failed,
				redirectTo
			});
		}

		const result = await secondFactorStep(getAuthContext(), {
			presentedToken: cookies.get(SESSION_COOKIE_NAME),
			code: input.code,
			client: clientInfo(event)
		});
		if (result.ok) {
			setSessionCookie(cookies, result.session);
			redirect(303, redirectTo);
		}
		if (result.reason === 'no_session') {
			// The pending session is gone (15 minutes passed, or it was revoked): start over.
			clearSessionCookie(cookies);
			return fail(401, {
				step: 'password' as const,
				email: '',
				message: nl.login.secondFactor.expired
			});
		}
		return fail(401, {
			step: 'second_factor' as const,
			message: nl.login.secondFactor.failed,
			redirectTo
		});
	}
};
