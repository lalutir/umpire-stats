import { redirect } from '@sveltejs/kit';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { listRecentMatches } from '$lib/server/db/match-queries';
import { isOwner } from '$lib/server/import/http';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, '/login');
	const { db } = getAuthContext();
	const saved = url.searchParams.get('saved');
	return {
		saved: isUuidV7(saved) ? saved : null,
		matches: listRecentMatches(db).map(({ match, homeName, awayName }) => ({
			id: match.id,
			date: match.matchDate,
			status: match.status as 'played' | 'scheduled' | 'cancelled',
			home: match.scope === 'international' ? match.homeCountry : homeName,
			away: match.scope === 'international' ? match.awayCountry : awayName
		}))
	};
};
