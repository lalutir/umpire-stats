import { fail, redirect } from '@sveltejs/kit';
import { MAX_NAME, MAX_SHORT } from '$lib/match-form';
import { cleanName } from '$lib/names';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { applyCupSplit, listCupSplitGroups, type CupSplitMove } from '$lib/server/db/cup-split';
import { ManageError } from '$lib/server/db/seasons';
import { isOwner, runContext } from '$lib/server/import/http';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const done = internalQuery(url.searchParams).get('done');
	return {
		groups: listCupSplitGroups(getAuthContext().db),
		done: done && /^\d{1,6}$/.test(done) ? Number(done) : null
	};
};

export const actions: Actions = {
	[ACTION.apply]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { error: 'unauthorised' as const });
		const form = await readForm(event.request);
		const text = (name: string) => cleanName(String(form.get(name) ?? ''));

		const moves: CupSplitMove[] = [];
		for (const competitionId of new Set(form.getAll('group').map(String))) {
			const name = text(`name.${competitionId}`);
			const round = text(`round.${competitionId}`);
			// An empty group stays as it is.
			if (!name || !round) continue;
			if (name.length > MAX_NAME || round.length > MAX_SHORT) {
				return fail(400, { error: 'invalid' as const });
			}
			const expected = Number(form.get(`count.${competitionId}`));
			moves.push({ competitionId, name, round, expected });
		}
		if (moves.length === 0) return fail(400, { error: 'nothing' as const });

		let changed: number;
		try {
			changed = applyCupSplit(runContext(event, event.locals.user.id), moves);
		} catch (cause) {
			if (cause instanceof ManageError) return fail(409, { error: 'countChanged' as const });
			throw cause;
		}
		redirect(303, toPublic(`/competitions/split?done=${changed}`));
	}
};
