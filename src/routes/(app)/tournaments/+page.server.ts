import { redirect } from '@sveltejs/kit';
import { and, count, isNotNull, isNull } from 'drizzle-orm';
import { tournamentForm } from '$lib/tournament-form';
import { formatDate } from '$lib/format';
import { getAuthContext } from '$lib/server/auth/context';
import { match } from '$lib/server/db/schema';
import { createTournament, listTournaments } from '$lib/server/db/tournaments';
import { isOwner } from '$lib/server/import/http';
import { submit } from '$lib/server/manage';
import { formChoices } from '$lib/server/tournaments/form-choices';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const matches = new Map(
		db
			.select({ id: match.tournamentId, n: count() })
			.from(match)
			.where(and(isNotNull(match.tournamentId), isNull(match.deletedAt)))
			.groupBy(match.tournamentId)
			.all()
			.map((row) => [row.id, row.n])
	);
	const done = internalQuery(url.searchParams).get('done');
	return {
		tournaments: listTournaments(db).map((row) => ({
			id: row.id,
			name: row.name,
			details: [
				row.seasonLabel,
				row.venueName,
				row.days.map((day) => formatDate(day.date)).join(', ')
			]
				.filter(Boolean)
				.join(' · '),
			matches: matches.get(row.id) ?? 0
		})),
		choices: formChoices(db),
		deleted: done === 'deleted'
	};
};

export const actions: Actions = {
	[ACTION.create]: (event) =>
		submit(event, 'create', tournamentForm, (context, data) => {
			const id = createTournament(context, data);
			return `/tournaments/${id}?done=created`;
		})
};
