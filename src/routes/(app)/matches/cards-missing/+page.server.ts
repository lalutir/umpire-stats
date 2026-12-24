import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { formatDate } from '$lib/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { parseForm, readForm } from '$lib/server/auth/schemas';
import { countCardsMissing, getMatch, listCardsMissing } from '$lib/server/db/match-queries';
import { updateMatch } from '$lib/server/db/matches';
import { isOwner } from '$lib/server/import/http';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 25;
const MAX_CARDS = 50;

const count = z
	.string()
	.trim()
	.regex(/^\d{1,2}$/)
	.transform(Number)
	.pipe(z.number().int().min(0).max(MAX_CARDS));

const cardsForm = z.object({
	matchId: z.string().refine(isUuidV7),
	green: count,
	yellow: count,
	red: count
});

/** "Geen kaarten": 0, 0 and 0 in one tap. */
const noneForm = z.object({ matchId: z.string().refine(isUuidV7) });

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const total = countCardsMissing(db);
	const requested = Number(internalQuery(url.searchParams).get('page') ?? '1');
	const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const page = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), lastPage) : 1;
	const items = listCardsMissing(db, PAGE_SIZE, (page - 1) * PAGE_SIZE);
	return {
		total,
		page,
		lastPage,
		matches: items.map(({ match, homeName, awayName }) => ({
			id: match.id,
			whenText: match.kickoffAt
				? formatLocalDateTime(match.kickoffAt)
				: match.matchDate
					? formatDate(match.matchDate)
					: null,
			seq: match.seqInSeason,
			home: homeName,
			away: awayName,
			green: match.cardsGreen,
			yellow: match.cardsYellow,
			red: match.cardsRed
		}))
	};
};

export const actions: Actions = {
	[ACTION.save]: async ({ locals, request }) => {
		if (!isOwner(locals)) return fail(403, { message: nl.cards.unauthorised });
		const form = await readForm(request);
		const input = parseForm(cardsForm, form);
		const matchId = String(form.get('matchId') ?? '');
		if (!input) return fail(400, { matchId, message: nl.cards.problem });
		return write(locals.user.id, input.matchId, {
			cardsGreen: input.green,
			cardsYellow: input.yellow,
			cardsRed: input.red
		});
	},

	[ACTION.none]: async ({ locals, request }) => {
		if (!isOwner(locals)) return fail(403, { message: nl.cards.unauthorised });
		const input = parseForm(noneForm, await readForm(request));
		if (!input) return fail(400, { message: nl.cards.problem });
		return write(locals.user.id, input.matchId, { cardsGreen: 0, cardsYellow: 0, cardsRed: 0 });
	}
};

function write(
	userId: string,
	matchId: string,
	cards: { cardsGreen: number; cardsYellow: number; cardsRed: number }
) {
	const { db, now } = getAuthContext();
	if (!getMatch(db, matchId)) return fail(404, { matchId, message: nl.cards.gone });
	updateMatch(db, matchId, cards, { now: () => now().toISOString(), changedBy: userId });
	return { matchId, saved: true as const };
}
