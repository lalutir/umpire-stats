import { redirect } from '@sveltejs/kit';
import { rolloverForm, seasonDatesForm, seasonForm } from '$lib/competition-form';
import { formatDate } from '$lib/format';
import { getAuthContext } from '$lib/server/auth/context';
import {
	createSeason,
	listSeasons,
	rolloverSeason,
	updateSeasonDates
} from '$lib/server/db/seasons';
import { isOwner } from '$lib/server/import/http';
import { submit } from '$lib/server/manage';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const seasons = listSeasons(getAuthContext().db).map((season) => ({
		...season,
		start: season.startDate ? formatDate(season.startDate) : '?',
		end: season.endDate ? formatDate(season.endDate) : '?'
	}));
	// Rolling over usually goes from the newest season to the one after it.
	const latest = seasons[0];
	const year = latest ? Number(latest.label.slice(5)) : null;
	const rolled = url.searchParams.get('rolled') ?? '';
	return {
		seasons,
		suggested: { from: latest?.id ?? '', to: year ? `${year}-${year + 1}` : '' },
		saved: url.searchParams.get('done') === 'saved',
		rolled: /^\d{1,4}$/.test(rolled) ? Number(rolled) : null
	};
};

export const actions: Actions = {
	create: (event) =>
		submit(event, 'create', seasonForm, (context, data) => {
			createSeason(context, data);
			return '/seasons?done=saved';
		}),
	dates: (event) =>
		submit(event, 'dates', seasonDatesForm, (context, data) => {
			updateSeasonDates(context, data);
			return '/seasons?done=saved';
		}),
	rollover: (event) =>
		submit(event, 'rollover', rolloverForm, (context, data) => {
			const { created } = rolloverSeason(context, data);
			return `/seasons?rolled=${created}`;
		})
};
