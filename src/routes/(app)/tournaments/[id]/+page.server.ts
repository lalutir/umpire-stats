import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { formatDate } from '$lib/format';
import { gradeText } from '$lib/match-form';
import {
	dayDateForm,
	dayForm,
	dayIdForm,
	dayNoteForm,
	MAX_NOTE_RAW,
	tournamentForm
} from '$lib/tournament-form';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import {
	addDay,
	softDeleteTournamentDay,
	softDeleteTournament,
	listTournaments,
	setDayNote,
	updateDay,
	updateTournament
} from '$lib/server/db/tournaments';
import { isOwner } from '$lib/server/import/http';
import { submit } from '$lib/server/manage';
import { formChoices } from '$lib/server/tournaments/form-choices';
import {
	internationalFeedback,
	totals,
	tournamentDays,
	tournamentMatches
} from '$lib/server/tournaments/summary';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

function find(id: string) {
	const { db } = getAuthContext();
	const row = isUuidV7(id) ? listTournaments(db).find((item) => item.id === id) : undefined;
	if (!row) error(404);
	return { db, row };
}

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db, row } = find(params.id);
	const matches = tournamentMatches(db, row.id);
	const international = internationalFeedback(db, row.competitionId, row.seasonId);
	const sources = nl.history.sources;

	const view = matches.map((item) => ({
		id: item.id,
		dayId: item.dayId,
		title:
			item.home || item.away
				? `${item.home ?? '?'} – ${item.away ?? '?'}`
				: nl.matches.unknownTeams,
		date: item.date ? formatDate(item.date) : null,
		competition: item.competition,
		round: item.round,
		partner: item.partner,
		cards:
			item.cardsGreen !== null && item.cardsYellow !== null && item.cardsRed !== null
				? { green: item.cardsGreen, yellow: item.cardsYellow, red: item.cardsRed }
				: null,
		grades: item.grades.map((grade) => ({
			label: sources[grade.source as keyof typeof sources],
			score: gradeText(grade.score10)
		})),
		feedback: [
			...(item.notes ? [{ label: nl.tournaments.matchNotes, body: item.notes }] : []),
			...item.feedbackNotes.map((note) => ({
				label: sources[note.source as keyof typeof sources],
				body: note.body
			})),
			...item.entries.map((entry) => ({
				label: [
					nl.feedback.types[entry.type as keyof typeof nl.feedback.types],
					formatDate(entry.entryDate)
				].join(' · '),
				body: entry.text
			}))
		]
	}));

	const days = tournamentDays(db, row.id);
	const known = new Set(days.map((day) => day.id));
	const done = internalQuery(url.searchParams).get('done');
	return {
		id: row.id,
		name: row.name,
		subtitle: [
			row.seasonLabel,
			nl.matchList.scopes[row.scope as keyof typeof nl.matchList.scopes],
			row.discipline
				? nl.matches.disciplines[row.discipline as keyof typeof nl.matches.disciplines]
				: null,
			row.venueName
		]
			.filter(Boolean)
			.join(' · '),
		values: {
			name: row.name,
			season: row.seasonId,
			discipline: row.discipline ?? '',
			scope: row.scope,
			venue: row.venueId ?? '',
			competition: row.competitionId ?? ''
		},
		choices: formChoices(db),
		days: days.map((day) => ({
			id: day.id,
			date: day.date,
			label: formatDate(day.date),
			note: day.note ?? ''
		})),
		groups: [
			...days.map((day) => ({
				id: day.id,
				label: formatDate(day.date),
				matches: view.filter((item) => item.dayId === day.id)
			})),
			{
				id: 'none',
				label: nl.tournaments.noDay,
				matches: view.filter((item) => !item.dayId || !known.has(item.dayId))
			}
		].filter((group) => group.matches.length > 0),
		totals: totals(matches),
		tournamentGrade: international.grade === null ? null : gradeText(international.grade),
		tournamentNote: international.note,
		done: (done === 'created' || done === 'saved' ? done : null) as 'created' | 'saved' | null
	};
};

/** One posted form of this tournament; `write` does the change. */
function post<S extends Parameters<typeof submit>[2]>(
	form: string,
	schema: S,
	write: Parameters<typeof submit<S>>[3],
	limit?: number
) {
	return (event: RequestEvent) => {
		if (!isUuidV7(event.params.id)) error(404);
		return submit(event, form, schema, write, limit);
	};
}

export const actions: Actions = {
	[ACTION.save]: (event) =>
		post('save', tournamentForm, (context, data) => {
			updateTournament(context, event.params.id, data);
			return `/tournaments/${event.params.id}?done=saved`;
		})(event),
	[ACTION.delete]: (event) =>
		post('delete', tournamentForm.pick({}), (context) => {
			softDeleteTournament(context, event.params.id);
			return '/tournaments?done=deleted';
		})(event),
	[ACTION.addDay]: (event) =>
		post('addDay', dayForm, (context, data) => {
			addDay(context, event.params.id, data.date);
			return `/tournaments/${event.params.id}?done=saved`;
		})(event),
	[ACTION.saveDay]: (event) =>
		post('saveDay', dayDateForm, (context, data) => {
			updateDay(context, event.params.id, data.day, data.date);
			return `/tournaments/${event.params.id}?done=saved`;
		})(event),
	[ACTION.deleteDay]: (event) =>
		post('deleteDay', dayIdForm, (context, data) => {
			softDeleteTournamentDay(context, event.params.id, data.day);
			return `/tournaments/${event.params.id}?done=saved`;
		})(event),
	[ACTION.saveNote]: (event) =>
		post(
			'saveNote',
			dayNoteForm,
			(context, data) => {
				setDayNote(context, event.params.id, data.day, data.body);
				return `/tournaments/${event.params.id}?done=saved`;
			},
			MAX_NOTE_RAW
		)(event)
};
