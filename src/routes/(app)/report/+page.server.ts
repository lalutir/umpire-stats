import { redirect } from '@sveltejs/kit';
import type { Discipline, FeedbackFrom, FeedbackType, PointStatus } from '$lib/enums';
import type { FeedbackItem } from '$lib/feedback-items';
import { parseStatsFilter } from '$lib/stats-query';
import { amsterdamDate, seasonLabelForDate } from '$lib/time';
import { getAuthContext } from '$lib/server/auth/context';
import { listFeedbackEntries } from '$lib/server/db/feedback-entries';
import { listSeasons } from '$lib/server/db/seasons';
import { loadStatsFacts } from '$lib/server/db/stats-facts';
import { reportTournaments } from '$lib/server/db/tournaments';
import { isOwner } from '$lib/server/import/http';
import { buildReport, REPORT_SECTIONS } from '$lib/server/stats/report';
import { MIN_MATCHES } from '$lib/server/stats/summary';
import { internalQuery, toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db, now } = getAuthContext();
	const query = internalQuery(url.searchParams);

	const parsed = parseStatsFilter(query);
	const today = amsterdamDate(now());
	const current = seasonLabelForDate(today);
	const seasons = listSeasons(db);
	const chosen = seasons.find((season) => season.id === parsed.season);
	const rangeError = !!parsed.from && !!parsed.to && parsed.from > parsed.to;
	const filter = {
		season: chosen?.id ?? '',
		discipline: parsed.discipline,
		from: rangeError ? undefined : parsed.from,
		to: rangeError ? undefined : parsed.to
	};

	const wanted = query.getAll('section');
	const ticked = REPORT_SECTIONS.filter((section) => wanted.includes(section));
	const sections = ticked.length > 0 ? ticked : [...REPORT_SECTIONS];
	const quotes = query.get('quotes') === '1';
	const names = query.get('names') === '1';

	const facts = loadStatsFacts(db);
	const entries = listFeedbackEntries(db).map((entry) => ({
		id: entry.id,
		entryDate: entry.entryDate,
		type: entry.type as FeedbackType,
		discipline: (entry.match?.discipline ?? null) as Discipline | null,
		fromKind: entry.fromKind as FeedbackFrom,
		fromName: entry.fromName,
		item: entry.item as FeedbackItem | null,
		pointStatus: entry.pointStatus as PointStatus | null,
		text: entry.text
	}));

	return {
		filter,
		rangeError,
		sectionKeys: [...REPORT_SECTIONS],
		sections,
		quotes,
		names,
		minMatches: MIN_MATCHES,
		created: today,
		// The current season first, also before it is stored.
		seasons: [
			{ id: seasons.find((season) => season.label === current)?.id ?? '', label: current },
			...seasons.filter((season) => season.label !== current)
		].map(({ id, label }) => ({ id, label })),
		report: buildReport(
			{ ...facts, entries, events: reportTournaments(db, today) },
			{ ...filter, season: chosen?.label ?? current, sections, quotes, names }
		)
	};
};
