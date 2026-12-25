import { fail, redirect } from '@sveltejs/kit';
import { parseMatchForm, type FieldErrors, type FormValues } from '$lib/match-form';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { isOwner } from '$lib/server/import/http';
import {
	newMatchDefaults,
	suggestions,
	tournamentGrades,
	tournamentNotes
} from '$lib/server/matches/form-data';
import { MatchFormError, saveNewMatch } from '$lib/server/matches/save';
import { internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db, now } = getAuthContext();
	const saved = internalQuery(url.searchParams).get('saved');
	return {
		saved: isUuidV7(saved) ? saved : null,
		defaults: newMatchDefaults(db, now()),
		suggestions: suggestions(db),
		tournamentGrades: tournamentGrades(db),
		tournamentNotes: tournamentNotes(db)
	};
};

const refused = (status: number, values: FormValues, errors: FieldErrors) =>
	fail(status, { values, errors });

export const actions: Actions = {
	default: async ({ locals, request }) => {
		if (!isOwner(locals)) return refused(403, {}, { _form: 'unauthorised' });
		const parsed = parseMatchForm(await readForm(request), { dateRequired: true });
		if (!parsed.ok) return refused(400, parsed.values, parsed.errors);
		const { db, now } = getAuthContext();
		let result;
		try {
			result = saveNewMatch(db, parsed.data, { now: now().toISOString(), userId: locals.user.id });
		} catch (error) {
			if (!(error instanceof MatchFormError)) throw error;
			return refused(400, parsed.values, { [error.field]: error.code });
		}
		if (result.already) redirect(303, toPublic(`/matches/${result.id}/edit?already=1`));
		redirect(
			303,
			toPublic(
				parsed.data.then === 'new'
					? `/matches/new?saved=${result.id}`
					: `/matches?saved=${result.id}`
			)
		);
	}
};
