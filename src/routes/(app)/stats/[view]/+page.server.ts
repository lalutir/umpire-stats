import { error, redirect } from '@sveltejs/kit';
import { FEEDBACK_SOURCES } from '$lib/feedback-items';
import { getAuthContext } from '$lib/server/auth/context';
import { loadStatsSelection } from '$lib/server/db/stats-selection';
import { isOwner } from '$lib/server/import/http';
import { bestsStats } from '$lib/server/stats/bests';
import { calibrationStats } from '$lib/server/stats/calibration';
import { coachStats } from '$lib/server/stats/coaches';
import { completenessStats } from '$lib/server/stats/completeness';
import { feedbackStats } from '$lib/server/stats/feedback';
import { internationalStats } from '$lib/server/stats/international';
import { itemStats } from '$lib/server/stats/items';
import { matchCharacterStats } from '$lib/server/stats/match-character';
import { progressionStats } from '$lib/server/stats/progression';
import { rematchStats } from '$lib/server/stats/rematches';
import { rhythmStats } from '$lib/server/stats/rhythm';
import { roundStats } from '$lib/server/stats/rounds';
import { teamFeedbackStats } from '$lib/server/stats/team-feedback';
import { trendStats } from '$lib/server/stats/trend';
import type { MatchFact, TournamentFact, TournamentNoteFact } from '$lib/server/stats/types';
import { venueStats } from '$lib/server/stats/venues';
import { internalQuery, toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

/** The longest search text that is read, as for the drill-down keys. */
const MAX_SEARCH = 200;

/** Only the statistics of the page that is open are computed. */
function statistics(
	view: string,
	selected: MatchFact[],
	tournaments: TournamentFact[],
	tournamentNotes: TournamentNoteFact[],
	params: URLSearchParams
) {
	switch (view) {
		case 'development':
			return {
				view,
				items: itemStats(selected),
				trend: trendStats(selected),
				calibration: calibrationStats(selected),
				progression: progressionStats(selected),
				bests: bestsStats(selected)
			} as const;
		case 'feedback': {
			const search = {
				q: params.get('q')?.trim().slice(0, MAX_SEARCH) || undefined,
				source: FEEDBACK_SOURCES.find((source) => source === params.get('source'))
			};
			return {
				view,
				search,
				feedback: feedbackStats(selected, search, tournamentNotes)
			} as const;
		}
		case 'matches':
			return {
				view,
				teamFeedback: teamFeedbackStats(selected),
				character: matchCharacterStats(selected),
				venues: venueStats(selected),
				rhythm: rhythmStats(selected),
				rematches: rematchStats(selected),
				rounds: roundStats(selected)
			} as const;
		case 'people':
			return { view, coaches: coachStats(selected) } as const;
		case 'international':
			return { view, international: internationalStats(selected, tournaments) } as const;
		case 'completeness':
			return { view, completeness: completenessStats(selected) } as const;
		default:
			error(404);
	}
}

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const query = internalQuery(url.searchParams);
	const { filter, selected, tournaments, tournamentNotes, options } = loadStatsSelection(db, query);
	return {
		filter,
		options,
		total: selected.length,
		stats: statistics(params.view, selected, tournaments, tournamentNotes, query)
	};
};
