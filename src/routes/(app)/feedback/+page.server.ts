import { fail, redirect } from '@sveltejs/kit';
import { DISCIPLINES, type Discipline, type FeedbackType } from '$lib/enums';
import { realDate } from '$lib/competition-form';
import { formatDate } from '$lib/format';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import { amsterdamDate, seasonLabelForDate } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import {
	FeedbackEntryNotFoundError,
	listFeedbackEntries,
	restoreFeedbackEntry,
	type FeedbackEntryView
} from '$lib/server/db/feedback-entries';
import { listSeasons } from '$lib/server/db/seasons';
import { loadStatsFacts } from '$lib/server/db/stats-facts';
import { matchLabel, postedValues } from '$lib/server/feedback-page';
import { isOwner } from '$lib/server/import/http';
import { matchName } from '$lib/server/stats/common';
import { summarise, type SummaryPeriod } from '$lib/server/stats/summary';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

const seasonName = (season: string) => fill(nl.feedback.currentSeason, { season });

const periodLabel = (period: SummaryPeriod) =>
	period.kind === 'season'
		? seasonName(period.season)
		: fill(nl.feedback.range, { from: formatDate(period.from), to: formatDate(period.to) });

const shown = (entry: FeedbackEntryView) => ({
	id: entry.id,
	date: formatDate(entry.entryDate),
	from: entry.fromKind as keyof typeof nl.feedback.froms,
	fromName: entry.fromName,
	type: entry.type as FeedbackType,
	item: entry.item as keyof typeof nl.matches.items | null,
	status: entry.pointStatus as keyof typeof nl.feedback.statuses | null,
	text: entry.text,
	match: entry.match && { id: entry.match.id, label: matchLabel(entry.match) }
});

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db, now } = getAuthContext();
	const query = internalQuery(url.searchParams);
	const done = query.get('done') === 'undeleted';

	// The deleted ones are of every period.
	if (query.get('deleted') === '1') {
		return {
			deleted: true as const,
			done,
			entries: listFeedbackEntries(db, { deleted: true }).map(shown)
		};
	}

	const current = seasonLabelForDate(amsterdamDate(now()));
	const seasons = listSeasons(db);
	const chosen = seasons.find((season) => season.id === query.get('season'));
	const from = query.get('from') ?? '';
	const to = query.get('to') ?? '';
	const range = realDate(from) && realDate(to) && from <= to;
	const period: SummaryPeriod = range
		? { kind: 'range', from, to }
		: { kind: 'season', season: chosen?.label ?? current };
	const discipline = DISCIPLINES.find((value) => value === query.get('discipline'));

	const { matches: facts, tournamentNotes } = loadStatsFacts(db);
	const entries = listFeedbackEntries(db);
	const summary = summarise(
		facts,
		entries.map((entry) => ({
			id: entry.id,
			entryDate: entry.entryDate,
			type: entry.type as FeedbackType,
			discipline: (entry.match?.discipline ?? null) as Discipline | null
		})),
		{ period, discipline },
		tournamentNotes
	);
	const views = new Map(entries.map((entry) => [entry.id, shown(entry)]));
	const labels = Object.fromEntries(
		facts.map((fact) => [
			fact.id,
			matchLabel({ date: fact.date, name: matchName(fact), deleted: false })
		])
	);
	const view = (list: { id: string }[]) => list.map(({ id }) => views.get(id)!);
	const { entries: inPeriod, tops, tips, ...counted } = summary;

	return {
		deleted: false as const,
		done,
		filter: { season: chosen?.id ?? '', from, to, discipline: discipline ?? '' },
		rangeError: !range && (from !== '' || to !== ''),
		// The current season first, also before it is stored.
		seasons: [
			{ id: seasons.find((season) => season.label === current)?.id ?? '', label: current },
			...seasons.filter((season) => season.label !== current)
		].map((season) => ({ value: season.id, label: seasonName(season.label) })),
		labels,
		periodLabel: periodLabel(summary.period),
		previousLabel: periodLabel(summary.previous),
		summary: {
			...counted,
			formNotes: summary.formNotes.map((note) => ({
				...note,
				date: note.date && formatDate(note.date)
			})),
			tops: view(tops),
			tips: view(tips)
		},
		entries: view(inPeriod)
	};
};

export const actions: Actions = {
	[ACTION.undelete]: async ({ locals, request }) => {
		const refuse = (status: number, problem: 'unauthorised' | 'invalid') =>
			fail(status, { problem });
		if (!isOwner(locals)) return refuse(403, 'unauthorised');
		const { id } = await postedValues(request);
		if (!isUuidV7(id)) return refuse(400, 'invalid');
		const { db, now } = getAuthContext();
		try {
			restoreFeedbackEntry(db, id, {
				now: () => now().toISOString(),
				changedBy: locals.user.id
			});
		} catch (cause) {
			if (cause instanceof FeedbackEntryNotFoundError) return refuse(400, 'invalid');
			throw cause;
		}
		redirect(303, toPublic('/feedback?deleted=1&done=undeleted'));
	}
};
