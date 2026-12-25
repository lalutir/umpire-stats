import { fail, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { formatDate } from '$lib/format';
import { formatLocalDateTime } from '$lib/time';
import { hashIp } from '$lib/server/auth/audit';
import { clientInfo } from '$lib/server/auth/client-info';
import { getAuthContext } from '$lib/server/auth/context';
import { countUsableRecoveryCodes, regenerateRecoveryCodes } from '$lib/server/auth/enrolment';
import {
	parseForm,
	readForm,
	sessionIdFormSchema,
	totpCodeFormSchema
} from '$lib/server/auth/schemas';
import {
	clearSessionCookie,
	listSessions,
	revokeOthersFor,
	revokeSessionFor
} from '$lib/server/auth/session';
import { latestSnapshot } from '$lib/server/backup';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.level !== 'full' || !locals.user || !locals.session) redirect(303, toPublic('/login'));
	const ctx = getAuthContext();
	const currentId = locals.session.id;
	const snapshot = latestSnapshot(ctx.db.$client.name, ctx.now());
	return {
		snapshot: { ...snapshot, dateText: snapshot.date && formatDate(snapshot.date) },
		// Times are formatted here, on the server, in Europe/Amsterdam (CLAUDE.md rule 5).
		sessions: listSessions(ctx, locals.user.id).map((item) => ({
			id: item.id,
			current: item.id === currentId,
			deviceLabel: item.deviceLabel ?? nl.settings.deviceUnknown,
			createdAt: item.createdAt,
			createdText: formatLocalDateTime(item.createdAt),
			lastSeenAt: item.lastSeenAt,
			lastSeenText: formatLocalDateTime(item.lastSeenAt)
		})),
		usableRecoveryCodes: countUsableRecoveryCodes(ctx, locals.user.id)
	};
};

export const actions: Actions = {
	// Every action checks the session level and acts on the caller's own sessions only.
	[ACTION.revoke]: async (event) => {
		const { locals, request, cookies } = event;
		if (locals.level !== 'full' || !locals.user || !locals.session) {
			return fail(403, { kind: 'revoke' as const, message: nl.settings.unauthorised });
		}
		const input = parseForm(sessionIdFormSchema, await readForm(request));
		if (!input)
			return fail(400, { kind: 'revoke' as const, message: nl.settings.sessions.nothingRevoked });

		const ctx = getAuthContext();
		const revoked = revokeSessionFor(ctx, {
			userId: locals.user.id,
			sessionId: input.sessionId,
			ipHash: hashIp(ctx.config, clientInfo(event).ip)
		});
		if (revoked && input.sessionId === locals.session.id) {
			// Revoked the device in use: it is logged out now.
			clearSessionCookie(cookies);
			redirect(303, toPublic('/login'));
		}
		return {
			kind: 'revoke' as const,
			message: revoked ? nl.settings.sessions.revoked : nl.settings.sessions.nothingRevoked
		};
	},

	[ACTION.revokeOthers]: async (event) => {
		const { locals } = event;
		if (locals.level !== 'full' || !locals.user || !locals.session) {
			return fail(403, { kind: 'revokeOthers' as const, message: nl.settings.unauthorised });
		}
		const ctx = getAuthContext();
		const count = revokeOthersFor(ctx, {
			userId: locals.user.id,
			keepSessionId: locals.session.id,
			ipHash: hashIp(ctx.config, clientInfo(event).ip)
		});
		return {
			kind: 'revokeOthers' as const,
			message: count > 0 ? nl.settings.sessions.revokedOthers : nl.settings.sessions.nothingRevoked
		};
	},

	[ACTION.regenerate]: async (event) => {
		const { locals, request } = event;
		if (locals.level !== 'full' || !locals.user || !locals.session) {
			return fail(403, { kind: 'regenerate' as const, message: nl.settings.unauthorised });
		}
		const input = parseForm(totpCodeFormSchema, await readForm(request));
		if (!input)
			return fail(400, { kind: 'regenerate' as const, message: nl.settings.recovery.failed });

		const result = await regenerateRecoveryCodes(getAuthContext(), {
			user: locals.user,
			code: input.code,
			client: clientInfo(event)
		});
		if (!result.ok)
			return fail(401, { kind: 'regenerate' as const, message: nl.settings.recovery.failed });
		// The new codes exist in this response only.
		return { kind: 'regenerate' as const, recoveryCodes: result.recoveryCodes };
	}
};
