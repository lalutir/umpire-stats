import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { nl } from '$lib/i18n/nl';
import { gradeText, tournamentKey } from '$lib/match-form';
import { overallGrade } from '$lib/overall-grade';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { parseForm, readForm } from '$lib/server/auth/schemas';
import { getMatch, listGrades, listNotes } from '$lib/server/db/match-queries';
import {
	InvalidMatchError,
	MatchDeletedError,
	MatchNotFoundError,
	RESTORABLE_MATCH_FIELDS,
	restoreMatch,
	restoreRevision,
	softDeleteMatch,
	StaleRevisionError,
	UnknownRevisionError,
	type WriteOptions
} from '$lib/server/db/matches';
import { findTournamentNote } from '$lib/server/import/entities';
import { liveTournament } from '$lib/server/db/tournament-link';
import { isOwner } from '$lib/server/import/http';
import { tournamentGrades } from '$lib/server/matches/form-data';
import { buildHistory, fieldFormatter } from '$lib/server/matches/history';
import { noteMeta } from '$lib/server/matches/note-meta';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const row = isUuidV7(params.id) ? getMatch(db, params.id, { includeDeleted: true }) : null;
	if (!row) error(404);

	const format = fieldFormatter(db);
	const fields = RESTORABLE_MATCH_FIELDS.filter(
		({ key }) => row[key] !== null && row[key] !== ''
	).map(({ key }) => ({ label: nl.history.fields[key], value: format(key, row[key]) }));
	const side = (teamId: string | null, country: string | null) =>
		row.scope === 'international' ? country : teamId && format('homeTeamId', teamId);
	const home = side(row.homeTeamId, row.homeCountry);
	const away = side(row.awayTeamId, row.awayCountry);

	// Also for a deleted match: its grades that were not removed by themselves.
	const grades = listGrades(db, row.id, { includeDeleted: true }).filter(
		(grade) => grade.deletedAt === null
	);
	const overall = overallGrade(grades.map((grade) => grade.score10));
	const tournament =
		row.scope === 'international' && row.competitionId
			? tournamentGrades(db)[
					tournamentKey(
						format('seasonId', row.seasonId),
						format('competitionId', row.competitionId)
					)
				]
			: undefined;

	const notes: { label: string; body: string; meta: string }[] = listNotes(db, row.id, {
		includeDeleted: true
	})
		.filter((note) => note.deletedAt === null && note.body !== '')
		.map((note) => ({
			label: nl.history.sources[note.source as keyof typeof nl.history.sources],
			body: note.body,
			meta: noteMeta(note)
		}));
	const tournamentNote =
		row.scope === 'international' && row.competitionId
			? findTournamentNote(db, row.competitionId, row.seasonId)
			: null;
	if (tournamentNote) {
		notes.push({
			label: nl.detail.tournament,
			body: tournamentNote.body,
			meta: noteMeta({ authorName: null, authoredAt: null, editedAt: tournamentNote.createdAt })
		});
	}

	const history = buildHistory(db, row.id);
	const done = internalQuery(url.searchParams).get('done');
	const linked = row.tournamentId ? liveTournament(db, row.tournamentId) : undefined;
	return {
		id: row.id,
		linked: linked ? { id: linked.id, name: linked.name } : null,
		deleted: row.deletedAt !== null,
		title: home || away ? `${home ?? '?'} – ${away ?? '?'}` : nl.matches.unknownTeams,
		fields,
		grades: grades.map((grade) => ({
			label: nl.history.sources[grade.source as keyof typeof nl.history.sources],
			score: gradeText(grade.score10)
		})),
		overall: overall === null ? null : gradeText(Math.round(overall * 100) / 100),
		tournamentGrade: tournament === undefined ? null : gradeText(tournament),
		notes,
		latest: history[0]?.revisionNo ?? 0,
		history,
		done: done && Object.hasOwn(nl.detail.done, done) ? (done as keyof typeof nl.detail.done) : null
	};
};

type Problem = keyof typeof nl.detail.errors;

const refused = (status: number, problem: Problem) => fail(status, { problem });

/** Runs one write for the logged-in owner and goes back to the match with what happened. */
function change(
	{ locals, params }: RequestEvent,
	write: (id: string, options: WriteOptions) => keyof typeof nl.detail.done
) {
	if (!isOwner(locals)) return refused(403, 'unauthorised');
	if (!isUuidV7(params.id)) error(404);
	const { now } = getAuthContext();
	const at = now().toISOString();
	let done: keyof typeof nl.detail.done;
	try {
		done = write(params.id, { now: () => at, changedBy: locals.user.id });
	} catch (cause) {
		if (cause instanceof MatchNotFoundError) error(404);
		if (cause instanceof MatchDeletedError) return refused(409, 'deleted');
		if (cause instanceof StaleRevisionError) return refused(409, 'stale');
		if (cause instanceof UnknownRevisionError) return refused(400, 'invalid');
		if (cause instanceof InvalidMatchError) return refused(409, 'merged');
		throw cause;
	}
	redirect(303, toPublic(`/matches/${params.id}?done=${done}`));
}

const revisionNumber = z.coerce.number().int().positive();
const restoreSchema = z.object({ revision: revisionNumber, latest: revisionNumber });

export const actions: Actions = {
	[ACTION.delete]: (event) =>
		change(event, (id, options) => {
			softDeleteMatch(getAuthContext().db, id, options);
			return 'deleted';
		}),
	[ACTION.undelete]: (event) =>
		change(event, (id, options) => {
			restoreMatch(getAuthContext().db, id, options);
			return 'undeleted';
		}),
	[ACTION.restore]: async (event) => {
		if (!isOwner(event.locals)) return refused(403, 'unauthorised');
		const parsed = parseForm(restoreSchema, await readForm(event.request));
		if (!parsed) return refused(400, 'invalid');
		const { revision, latest } = parsed;
		return change(event, (id, options) => {
			const { changed } = restoreRevision(getAuthContext().db, id, revision, latest, options);
			return changed ? 'restored' : 'unchanged';
		});
	}
};
