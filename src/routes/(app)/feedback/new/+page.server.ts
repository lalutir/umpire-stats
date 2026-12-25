import { fail, redirect } from '@sveltejs/kit';
import { feedbackEntryForm, newEntryId } from '$lib/feedback-form';
import { parseFields } from '$lib/competition-form';
import { amsterdamDate } from '$lib/time';
import { uuidv7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import {
	createFeedbackEntry,
	FeedbackEntryError,
	linkedMatches
} from '$lib/server/db/feedback-entries';
import { matchLabel, postedValues } from '$lib/server/feedback-page';
import { isOwner } from '$lib/server/import/http';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db, now } = getAuthContext();
	return {
		// Made here, so the same form posted twice makes one entry.
		id: uuidv7(),
		today: amsterdamDate(now()),
		matches: linkedMatches(db).map((found) => ({ value: found.id, label: matchLabel(found) }))
	};
};

export const actions: Actions = {
	[ACTION.save]: async ({ locals, request }) => {
		const refuse = (
			status: number,
			values: Record<string, string>,
			errors: Record<string, string>
		) => fail(status, { values, errors });
		if (!isOwner(locals)) return refuse(403, {}, { _form: 'unauthorised' });
		const values = await postedValues(request);
		const id = newEntryId.safeParse(values);
		if (!id.success) return refuse(400, values, { _form: 'invalid' });
		const parsed = parseFields(feedbackEntryForm, values);
		if (!parsed.ok) return refuse(400, values, parsed.errors);
		const { db, now } = getAuthContext();
		let stored;
		try {
			stored = createFeedbackEntry(db, id.data.id, parsed.data, {
				now: () => now().toISOString(),
				changedBy: locals.user.id
			});
		} catch (cause) {
			if (cause instanceof FeedbackEntryError) {
				return refuse(400, values, { [cause.field]: cause.code });
			}
			throw cause;
		}
		// A second post of one form writes nothing; with other values it must not claim they were saved.
		const same = Object.entries(parsed.data).every(
			([key, value]) => stored[key as keyof typeof parsed.data] === value
		);
		redirect(303, toPublic(`/feedback/${id.data.id}?done=${same ? 'created' : 'unchanged'}`));
	}
};
