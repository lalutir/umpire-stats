import { fail, redirect } from '@sveltejs/kit';
import { formatDate } from '$lib/format';
import { nl } from '$lib/i18n/nl';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { decisionsFrom } from '$lib/server/import/decisions';
import { isOwner, runContext } from '$lib/server/import/http';
import { InvalidDecisionError } from '$lib/server/import/types';
import {
	applyBackfill,
	previewBackfill,
	StaleBackfillError
} from '$lib/server/tournaments/backfill';
import { markNamed } from '$lib/server/tournaments/suggest';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db, now } = getAuthContext();
	const matches = previewBackfill(db, now().toISOString());
	return {
		matches: markNamed(matches).map((item) => ({
			...item,
			title:
				item.home || item.away
					? `${item.home ?? '?'} – ${item.away ?? '?'}`
					: nl.matches.unknownTeams,
			dateText: item.date ? formatDate(item.date) : null
		})),
		saved: internalQuery(url.searchParams).get('done') === 'saved'
	};
};

export const actions: Actions = {
	[ACTION.confirm]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { problem: 'unauthorised' as const });
		const entries = [...(await readForm(event.request)).entries()];
		const revisions: Record<string, number> = {};
		for (const [name, value] of entries) {
			const [kind, ref] = name.split('.');
			if (kind === 'revision') revisions[ref] = Number(value);
		}
		try {
			applyBackfill(runContext(event, event.locals.user.id), decisionsFrom(entries), revisions);
		} catch (cause) {
			if (cause instanceof StaleBackfillError || cause instanceof InvalidDecisionError) {
				return fail(409, { problem: 'stale' as const });
			}
			throw cause;
		}
		redirect(303, toPublic('/tournaments/suggestions?done=saved'));
	}
};
