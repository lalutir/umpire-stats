// Saving the match form: one immediate transaction per post, through the match repository, so the
// match, its grades and notes, new names and the revisions commit together or not at all. Nothing
// is deleted (a replaced tournament grade or note gets deleted_at).

import { eq } from 'drizzle-orm';
import type { CompetitionScope } from '../../enums';
import { FEEDBACK_SOURCES, ITEM_TOP_SCORE, type FeedbackSource } from '../../feedback-items';
import { normaliseNote, type GradeEntry, type MatchFormData } from '../../match-form';
import { normalizeName, cleanName } from '../../names';
import { amsterdamDate, seasonLabelForDate } from '../../time';
import type { AppDatabase } from '../db/client';
import { listGrades, listNotes } from '../db/match-queries';
import {
	createMatch,
	setGrade,
	setNote,
	updateMatch,
	type MatchPatch,
	type MatchRow
} from '../db/matches';
import { latestRevision, type DbTransaction } from '../db/revisions';
import { competition, match, person, team } from '../db/schema';
import { ensureDay, liveTournament } from '../db/tournament-link';
import {
	createPerson,
	createTeam,
	createTournamentGrade,
	findOrCreateCompetition,
	findOrCreateSeason,
	findTournamentGrade,
	findTournamentNote,
	loadPersonEntries,
	loadTeamEntries,
	NameIndex,
	replaceTournamentNote,
	softDeleteTournamentGrade
} from '../import/entities';

/** A refusal that only the database can know about: which field, and the code of its text. */
export class MatchFormError extends Error {
	constructor(
		readonly field: string,
		readonly code: string
	) {
		super(code);
		this.name = 'MatchFormError';
	}
}

export interface SaveContext {
	/** ISO 8601 UTC. */
	now: string;
	userId: string;
}

const SAME = 1e-9;

function writeOptions(context: SaveContext) {
	return { now: () => context.now, changedBy: context.userId };
}

function personId(tx: DbTransaction, name: string | null, now: string): string | null {
	if (!name) return null;
	const found = new NameIndex(loadPersonEntries(tx)).find(name);
	return (found ?? createPerson(tx, name, now)).id;
}

function teamId(tx: DbTransaction, name: string | null, now: string): string | null {
	if (!name) return null;
	const found = new NameIndex(loadTeamEntries(tx)).find(name);
	return (found ?? createTeam(tx, name, now)).id;
}

function writeGrade(
	tx: DbTransaction,
	matchId: string,
	source: FeedbackSource,
	entry: GradeEntry,
	context: SaveContext
): void {
	const scores = entry.items ? Object.values(entry.items) : null;
	setGrade(
		tx,
		matchId,
		{
			source,
			score10: entry.score10,
			itemScores: entry.items,
			rawTotal: scores ? scores.reduce((a, b) => a + b, 0) : null,
			rawMax: scores ? scores.length * ITEM_TOP_SCORE : null,
			formVersion: scores ? 'v2_1to5' : null
		},
		writeOptions(context)
	);
}

/**
 * The one grade of a tournament and season. Writes nothing for an empty field, for the pre-filled
 * value left as it was, or for the stored value; returns whether it wrote.
 */
function writeTournamentGrade(
	tx: DbTransaction,
	data: MatchFormData,
	row: MatchRow,
	now: string
): boolean {
	const score10 = data.tournamentGrade;
	if (row.scope !== 'international' || score10 === null || !row.competitionId) return false;
	const shown = data.tournamentGradeShown;
	if (shown !== null && Math.abs(shown - score10) < SAME) return false;
	const existing = findTournamentGrade(tx, row.competitionId, row.seasonId);
	if (existing && Math.abs(existing.score10 - score10) < SAME) return false;
	if (existing) softDeleteTournamentGrade(tx, existing.id, now);
	createTournamentGrade(
		tx,
		{ competitionId: row.competitionId, seasonId: row.seasonId, score10, note: existing?.note },
		now
	);
	return true;
}

/**
 * The note of a tournament and season, with or without a grade. Writes nothing when not posted, for
 * the pre-filled text left as it was, or for the stored text; returns whether it wrote.
 */
function writeTournamentNote(
	tx: DbTransaction,
	data: MatchFormData,
	row: MatchRow,
	now: string
): boolean {
	const body = data.tournamentNote;
	if (row.scope !== 'international' || body === undefined || !row.competitionId) return false;
	if (body === data.tournamentNoteShown) return false;
	const existing = findTournamentNote(tx, row.competitionId, row.seasonId);
	if (normaliseNote(existing?.body ?? '') === body) return false;
	replaceTournamentNote(
		tx,
		{ competitionId: row.competitionId, seasonId: row.seasonId, body },
		now
	);
	return true;
}

/**
 * The tournament the form chose and its day on the match date, which is created when the tournament
 * has none yet. A tournament outside the season of the match is refused.
 */
function tournamentFor(
	tx: DbTransaction,
	tournamentId: string,
	seasonId: string,
	date: string | null,
	now: string
): { tournamentId: string; tournamentDayId: string | null } {
	if (liveTournament(tx, tournamentId)?.seasonId !== seasonId) {
		throw new MatchFormError('tournamentLink', 'tournament');
	}
	return {
		tournamentId,
		tournamentDayId: date ? ensureDay(tx, tournamentId, date, now).id : null
	};
}

/**
 * Creates the match the form describes, with the client's id. A post with an id that already
 * exists writes nothing (`already`), so a retry never duplicates a match, grade or name.
 */
export function saveNewMatch(
	db: AppDatabase,
	data: MatchFormData,
	context: SaveContext
): { id: string; already: boolean } {
	const { id, date } = data;
	if (!id || data.revision !== null) throw new MatchFormError('_form', 'invalid');
	if (!date) throw new MatchFormError('date', 'date_required');
	if (data.status === 'cancelled') throw new MatchFormError('status', 'choice');
	const { now } = context;

	return db.transaction(
		(tx) => {
			if (tx.select({ id: match.id }).from(match).where(eq(match.id, id)).get()) {
				return { id, already: true };
			}
			const national = data.scope === 'national';
			const played = data.status === 'played';
			const seasonId = findOrCreateSeason(tx, seasonLabelForDate(date), now);
			const competitionName = national ? data.competition : data.tournament;
			const row = createMatch(
				tx,
				{
					id,
					source: 'manual',
					seasonId,
					scope: data.scope,
					status: data.status,
					discipline: data.discipline,
					matchDate: date,
					competitionId: competitionName
						? findOrCreateCompetition(tx, competitionName, seasonId, now, data.scope)
						: null,
					classLabel: national ? competitionName : null,
					category: data.category,
					round: data.round,
					homeTeamId: national ? teamId(tx, data.homeTeam, now) : null,
					awayTeamId: national ? teamId(tx, data.awayTeam, now) : null,
					homeCountry: national ? null : data.homeCountry,
					awayCountry: national ? null : data.awayCountry,
					partnerId: personId(tx, data.partner, now),
					cardsGreen: played ? (data.cardsGreen ?? 0) : null,
					cardsYellow: played ? (data.cardsYellow ?? 0) : null,
					cardsRed: played ? (data.cardsRed ?? 0) : null,
					homeScore: played ? data.homeScore : null,
					awayScore: played ? data.awayScore : null,
					notes: data.notes,
					...(data.tournamentLink
						? tournamentFor(tx, data.tournamentLink, seasonId, date, now)
						: {})
				},
				writeOptions(context)
			);
			for (const source of FEEDBACK_SOURCES) {
				const entry = data.grades[source];
				if (entry) writeGrade(tx, id, source, entry, context);
			}
			for (const source of FEEDBACK_SOURCES) {
				const body = data.sourceNotes[source];
				if (body) setNote(tx, id, { source, body, editedAt: now }, writeOptions(context));
			}
			writeTournamentGrade(tx, data, row, now);
			writeTournamentNote(tx, data, row, now);
			return { id, already: false };
		},
		{ behavior: 'immediate' }
	);
}

/** True when the typed name is not another spelling of the stored one. */
function renamed(typed: string | null, stored: string | null | undefined): boolean {
	return normalizeName(typed ?? '') !== normalizeName(stored ?? '');
}

/** The fields of the form that differ from the stored match. Off-form columns are never touched. */
function editPatch(
	tx: DbTransaction,
	current: MatchRow,
	data: MatchFormData,
	now: string
): MatchPatch {
	const patch: Record<string, unknown> = {};
	const set = (key: keyof MatchRow, value: unknown) => {
		if (value !== current[key]) patch[key] = value;
	};
	const setText = (
		key: 'category' | 'round' | 'homeCountry' | 'awayCountry',
		value: string | null
	) => {
		if (cleanName(current[key] ?? '') !== (value ?? '')) patch[key] = value;
	};
	const national = current.scope === 'national';
	const teamName = (id: string | null) =>
		id ? tx.select().from(team).where(eq(team.id, id)).get()?.name : null;
	const personName = (id: string | null) =>
		id ? tx.select().from(person).where(eq(person.id, id)).get()?.displayName : null;

	set('status', data.status);
	set('discipline', data.discipline);
	setText('category', data.category);
	setText('round', data.round);
	if (((current.notes ?? '').replace(/\r\n?/g, '\n').trim() || null) !== data.notes) {
		patch.notes = data.notes;
	}
	if (renamed(data.partner, personName(current.partnerId))) {
		set('partnerId', personId(tx, data.partner, now));
	}
	if (national) {
		if (renamed(data.homeTeam, teamName(current.homeTeamId))) {
			set('homeTeamId', teamId(tx, data.homeTeam, now));
		}
		if (renamed(data.awayTeam, teamName(current.awayTeamId))) {
			set('awayTeamId', teamId(tx, data.awayTeam, now));
		}
	} else {
		setText('homeCountry', data.homeCountry);
		setText('awayCountry', data.awayCountry);
	}
	// Back to not played: as for a new scheduled match, cards and score are unknown, not 0.
	// The revision before this one keeps what was stored.
	const played = data.status === 'played';
	if (played || current.status === 'played') {
		for (const key of [
			'cardsGreen',
			'cardsYellow',
			'cardsRed',
			'homeScore',
			'awayScore'
		] as const) {
			set(key, played ? data[key] : null);
		}
	}

	// Season and competition: a season is derived again only when the date changes, and the
	// competition then moves to the competition of the same name in that season.
	let seasonId = current.seasonId;
	if (data.date && data.date !== current.matchDate) {
		patch.matchDate = data.date;
		seasonId = findOrCreateSeason(tx, seasonLabelForDate(data.date), now);
		set('seasonId', seasonId);
	}
	const stored = current.competitionId
		? tx.select().from(competition).where(eq(competition.id, current.competitionId)).get()
		: undefined;
	const typed = national ? data.competition : data.tournament;
	const changed = renamed(typed, stored?.name);
	if (changed || (seasonId !== current.seasonId && typed)) {
		set(
			'competitionId',
			typed
				? findOrCreateCompetition(
						tx,
						typed,
						seasonId,
						now,
						// Only moved to another season: it stays a competition of the same kind.
						(changed ? current.scope : stored!.scope) as CompetitionScope
					)
				: null
		);
		if (national && changed) set('classLabel', typed);
	}

	// The day follows the date: it is chosen again when the tournament or the date changes. A date
	// that leaves the season of an unchanged tournament is left to the repository, which clears it.
	const linked = data.tournamentLink === undefined ? current.tournamentId : data.tournamentLink;
	if (linked !== current.tournamentId) {
		if (linked) {
			const date = data.date ?? current.matchDate;
			Object.assign(patch, tournamentFor(tx, linked, seasonId, date, now));
		} else patch.tournamentId = null;
	} else if (linked && patch.matchDate && liveTournament(tx, linked)?.seasonId === seasonId) {
		Object.assign(patch, tournamentFor(tx, linked, seasonId, data.date, now));
	}
	return patch as MatchPatch;
}

/**
 * Applies the edit form to a live match. Returns false when there is no such match. An edit page
 * that is out of date (the match got a newer revision) may not change anything; posting a save that
 * changes nothing, such as a retry of one already applied, succeeds.
 */
export function saveEdit(
	db: AppDatabase,
	id: string,
	data: MatchFormData,
	context: SaveContext
): boolean {
	const { now } = context;
	return db.transaction(
		(tx) => {
			const current = tx.select().from(match).where(eq(match.id, id)).get();
			if (!current || current.deletedAt !== null) return false;
			if (data.scope !== current.scope) throw new MatchFormError('_form', 'invalid');
			if (data.status === 'cancelled' && current.status !== 'cancelled') {
				throw new MatchFormError('status', 'choice');
			}
			if (!data.date && current.matchDate) throw new MatchFormError('date', 'date_required');
			if (data.date && current.kickoffAt && data.date !== amsterdamDate(current.kickoffAt)) {
				throw new MatchFormError('date', 'date_kickoff');
			}
			const grades = listGrades(tx, id);
			const notes = listNotes(tx, id);
			const written = grades.length > 0 || notes.some((note) => note.body !== '');
			if (data.status !== current.status && data.status !== 'played' && written) {
				throw new MatchFormError('status', 'grades_not_played');
			}

			const before = latestRevision(tx, id);
			const row = updateMatch(tx, id, editPatch(tx, current, data, now), writeOptions(context));
			for (const source of FEEDBACK_SOURCES) {
				const entry = data.grades[source];
				if (!entry) continue;
				const stored = grades.find((grade) => grade.source === source);
				// A grade typed as it already is keeps its item scores.
				if (stored && !entry.items && Math.abs(stored.score10 - entry.score10) < SAME) continue;
				writeGrade(tx, id, source, entry, context);
			}
			// A changed note keeps its author and date; an unchanged one is not written at all.
			for (const source of FEEDBACK_SOURCES) {
				const body = data.sourceNotes[source];
				const stored = notes.find((note) => note.source === source);
				if (body === undefined || normaliseNote(stored?.body ?? '') === body) continue;
				setNote(tx, id, { source, body, editedAt: now }, writeOptions(context));
			}
			const wroteGrade = writeTournamentGrade(tx, data, row, now);
			const wroteNote = writeTournamentNote(tx, data, row, now);
			const changed = wroteGrade || wroteNote || latestRevision(tx, id) !== before;
			// Thrown inside the transaction: everything above is rolled back.
			if (changed && data.revision !== before) throw new MatchFormError('_form', 'stale');
			return true;
		},
		{ behavior: 'immediate' }
	);
}
