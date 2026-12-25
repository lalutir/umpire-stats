import { error, fail, redirect } from '@sveltejs/kit';
import { parseMatchForm, type FieldErrors, type FormValues } from '$lib/match-form';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { getMatch } from '$lib/server/db/match-queries';
import { isOwner } from '$lib/server/import/http';
import {
	loadForEdit,
	suggestions,
	tournamentGrades,
	tournamentNotes
} from '$lib/server/matches/form-data';
import { MatchFormError, saveEdit } from '$lib/server/matches/save';
import { internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const stored = isUuidV7(params.id) ? loadForEdit(db, params.id) : null;
	if (!stored) error(404);
	return {
		...stored,
		already: internalQuery(url.searchParams).get('already') === '1',
		suggestions: suggestions(db),
		tournamentGrades: tournamentGrades(db),
		tournamentNotes: tournamentNotes(db)
	};
};

const refused = (status: number, values: FormValues, errors: FieldErrors) =>
	fail(status, { values, errors });

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		if (!isOwner(locals)) return refused(403, {}, { _form: 'unauthorised' });
		const { db, now } = getAuthContext();
		const current = isUuidV7(params.id) ? getMatch(db, params.id) : null;
		if (!current) error(404);
		const parsed = parseMatchForm(await readForm(request), {
			dateRequired: current.matchDate !== null,
			stored: loadForEdit(db, current.id)?.values
		});
		if (!parsed.ok) return refused(400, parsed.values, parsed.errors);
		try {
			const found = saveEdit(db, current.id, parsed.data, {
				now: now().toISOString(),
				userId: locals.user.id
			});
			if (!found) error(404);
		} catch (cause) {
			if (!(cause instanceof MatchFormError)) throw cause;
			return refused(400, parsed.values, { [cause.field]: cause.code });
		}
		redirect(
			303,
			toPublic(
				parsed.data.then === 'new'
					? `/matches/new?saved=${current.id}`
					: `/matches?saved=${current.id}`
			)
		);
	}
};
