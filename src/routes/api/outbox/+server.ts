import { json } from '@sveltejs/kit';
import { getAuthContext } from '$lib/server/auth/context';
import { isOwner } from '$lib/server/import/http';
import { applyOutbox, outboxSchema } from '$lib/server/matches/sync';
import type { RequestHandler } from './$types';

// One saved match from a device's outbox. The guard has already required a full session, the same
// Origin and X-Requested-With: fetch.
export const POST: RequestHandler = async ({ locals, request }) => {
	if (!isOwner(locals)) return new Response('Unauthorized', { status: 401 });
	const parsed = outboxSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return json({ errors: { _form: 'invalid' } }, { status: 400 });
	const { db, now } = getAuthContext();
	const answer = applyOutbox(db, parsed.data, {
		now: now().toISOString(),
		userId: locals.user.id
	});
	return json(answer.body, { status: answer.status });
};
