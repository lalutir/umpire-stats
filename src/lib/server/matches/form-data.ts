// What the match form needs from the database: defaults for a new match, suggestions for the text
// fields, the grades and notes of tournaments, and the stored values of a match to edit.

import { and, asc, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { FEEDBACK_SOURCES, FEEDBACK_ITEMS, type FeedbackSource } from '../../feedback-items';
import {
	gradeText,
	itemField,
	noteField,
	scoreField,
	tournamentKey,
	type FormValues
} from '../../match-form';
import { normalizeName } from '../../names';
import { amsterdamDate, seasonLabelForDate } from '../../time';
import type { AppDatabase } from '../db/client';
import { getMatch, listGrades, listNotes } from '../db/match-queries';
import {
	competition,
	match,
	person,
	season,
	team,
	tournamentGrade,
	tournamentNote
} from '../db/schema';
import { notDeleted } from '../db/soft-delete';
import { listTournaments } from '../db/tournaments';
import { latestRevision } from '../db/revisions';
import { noteMeta } from './note-meta';

export interface Suggestions {
	partners: string[];
	teams: string[];
	competitions: string[];
	tournaments: string[];
	countries: string[];
	categories: string[];
	/** The owner's tournaments a match can be linked to, with the label of their season. */
	events: { id: string; name: string; season: string }[];
}

/** Grades of tournaments by `tournamentKey`. */
export type TournamentGrades = Record<string, number>;

/** Today, and the scope and discipline of the match entered last by hand. */
export function newMatchDefaults(db: AppDatabase, now: Date): FormValues {
	const last = db
		.select({ scope: match.scope, discipline: match.discipline })
		.from(match)
		.where(and(eq(match.source, 'manual'), notDeleted(match)))
		.orderBy(desc(match.createdAt), desc(match.id))
		.limit(1)
		.get();
	return {
		scope: last?.scope ?? 'national',
		discipline: last?.discipline ?? '',
		date: amsterdamDate(now),
		status: 'played',
		cardsGreen: '0',
		cardsYellow: '0',
		cardsRed: '0'
	};
}

/** Sorted, one spelling per normalised name. */
function distinct(values: (string | null)[]): string[] {
	const byKey = new Map<string, string>();
	for (const value of values) {
		if (value && !byKey.has(normalizeName(value))) byKey.set(normalizeName(value), value);
	}
	return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'nl'));
}

/**
 * The competition names to offer. The newest season that has a name decides for it, so an older row
 * of the same competition does not bring an archived one back. Tournaments are judged on their own.
 */
function offeredCompetitions(db: AppDatabase): { name: string; tournament: boolean }[] {
	const rows = db
		.select({
			name: competition.name,
			scope: competition.scope,
			season: season.label,
			archived: isNotNull(competition.archivedAt).mapWith(Boolean)
		})
		.from(competition)
		.leftJoin(season, eq(season.id, competition.seasonId))
		.where(notDeleted(competition))
		.all();
	const newest = new Map<string, { season: string; archived: boolean }>();
	const keyed = rows.map((row) => {
		const tournament = row.scope === 'international';
		const key = `${tournament}:${normalizeName(row.name)}`;
		const label = row.season ?? '';
		const seen = newest.get(key);
		if (!seen || label > seen.season) {
			newest.set(key, { season: label, archived: row.archived });
		} else if (label === seen.season) {
			seen.archived ||= row.archived;
		}
		return { name: row.name, tournament, key };
	});
	return keyed.filter((row) => !newest.get(row.key)?.archived);
}

export function suggestions(db: AppDatabase): Suggestions {
	const competitions = offeredCompetitions(db);
	const matches = db
		.select({
			home: match.homeCountry,
			away: match.awayCountry,
			category: match.category
		})
		.from(match)
		.where(notDeleted(match))
		.all();
	// The national side of the form takes every local competition: national, district and other.
	const named = (tournament: boolean) =>
		distinct(competitions.filter((row) => row.tournament === tournament).map((row) => row.name));
	return {
		partners: distinct(
			db
				.select({ name: person.displayName })
				.from(person)
				.where(notDeleted(person))
				.all()
				.map((row) => row.name)
		),
		teams: distinct(
			db
				.select({ name: team.name })
				.from(team)
				.where(notDeleted(team))
				.all()
				.map((row) => row.name)
		),
		competitions: named(false),
		tournaments: named(true),
		countries: distinct(matches.flatMap((row) => [row.home, row.away])),
		categories: distinct(matches.map((row) => row.category)),
		events: listTournaments(db).map(({ id, name, seasonLabel }) => ({
			id,
			name,
			season: seasonLabel
		}))
	};
}

/** The live committee grade of every tournament and season. */
export function tournamentGrades(db: AppDatabase): TournamentGrades {
	const rows = db
		.select({
			name: competition.name,
			season: season.label,
			score10: tournamentGrade.score10
		})
		.from(tournamentGrade)
		.innerJoin(competition, eq(competition.id, tournamentGrade.competitionId))
		.innerJoin(season, eq(season.id, tournamentGrade.seasonId))
		.where(
			and(
				eq(tournamentGrade.source, 'tournament_committee'),
				isNull(tournamentGrade.deletedAt),
				isNull(competition.deletedAt)
			)
		)
		.orderBy(asc(tournamentGrade.createdAt))
		.all();
	return Object.fromEntries(rows.map((row) => [tournamentKey(row.season, row.name), row.score10]));
}

/** Notes of tournaments by `tournamentKey`. */
export type TournamentNotes = Record<string, string>;

export function tournamentNotes(db: AppDatabase): TournamentNotes {
	const rows = db
		.select({ name: competition.name, season: season.label, body: tournamentNote.body })
		.from(tournamentNote)
		.innerJoin(competition, eq(competition.id, tournamentNote.competitionId))
		.innerJoin(season, eq(season.id, tournamentNote.seasonId))
		.where(and(notDeleted(tournamentNote), isNull(competition.deletedAt)))
		.orderBy(asc(tournamentNote.createdAt))
		.all();
	return Object.fromEntries(rows.map((row) => [tournamentKey(row.season, row.name), row.body]));
}

export interface EditData {
	values: FormValues;
	seasonLabel: string;
	storedStatus: string;
	/** Grades already stored, shown next to the empty inputs. */
	stored: Partial<Record<FeedbackSource, number>>;
	/** The sources with a stored note, each with its author and date as text. */
	notes: Partial<Record<FeedbackSource, string>>;
}

/** The stored match as form values, or null when there is no live match with this id. */
export function loadForEdit(db: AppDatabase, id: string): EditData | null {
	const row = getMatch(db, id);
	if (!row) return null;
	const teamName = (teamId: string | null) =>
		teamId ? (db.select().from(team).where(eq(team.id, teamId)).get()?.name ?? '') : '';
	const partner = row.partnerId
		? db.select().from(person).where(eq(person.id, row.partnerId)).get()?.displayName
		: '';
	const competitionName = row.competitionId
		? db.select().from(competition).where(eq(competition.id, row.competitionId)).get()?.name
		: '';
	const seasonLabel =
		db.select().from(season).where(eq(season.id, row.seasonId)).get()?.label ??
		(row.matchDate ? seasonLabelForDate(row.matchDate) : '');
	const text = (value: string | number | null | undefined) =>
		value === null || value === undefined ? '' : String(value);
	const national = row.scope === 'national';
	const tournament = national ? '' : text(competitionName);
	const grade = tournament
		? tournamentGrades(db)[tournamentKey(seasonLabel, tournament)]
		: undefined;
	const shown = grade === undefined ? '' : gradeText(grade);
	const note = tournament
		? (tournamentNotes(db)[tournamentKey(seasonLabel, tournament)] ?? '')
		: '';
	const values: FormValues = {
		id: row.id,
		revision: text(latestRevision(db, id)),
		scope: row.scope,
		date: text(row.matchDate),
		status: row.status,
		discipline: text(row.discipline),
		competition: national ? text(competitionName) : '',
		tournament,
		category: text(row.category),
		round: text(row.round),
		homeTeam: teamName(row.homeTeamId),
		awayTeam: teamName(row.awayTeamId),
		homeCountry: text(row.homeCountry),
		awayCountry: text(row.awayCountry),
		partner: text(partner),
		cardsGreen: text(row.cardsGreen),
		cardsYellow: text(row.cardsYellow),
		cardsRed: text(row.cardsRed),
		homeScore: text(row.homeScore),
		awayScore: text(row.awayScore),
		notes: text(row.notes),
		tournamentGrade: shown,
		tournamentGradeShown: shown,
		tournamentNote: note,
		tournamentNoteShown: note,
		tournamentLink: text(row.tournamentId)
	};
	// The grade inputs start empty: empty means unchanged.
	for (const source of FEEDBACK_SOURCES) {
		values[scoreField(source)] = '';
		for (const item of FEEDBACK_ITEMS[source]) values[itemField(source, item)] = '';
		values[noteField(source)] = '';
	}
	// The note inputs hold the stored text: emptying one clears it.
	const notes: EditData['notes'] = {};
	for (const item of listNotes(db, id)) {
		const source = FEEDBACK_SOURCES.find((candidate) => candidate === item.source);
		if (!source || item.body === '') continue;
		values[noteField(source)] = item.body;
		notes[source] = noteMeta(item);
	}
	const stored: EditData['stored'] = {};
	for (const item of listGrades(db, id)) {
		const source = FEEDBACK_SOURCES.find((candidate) => candidate === item.source);
		if (source) stored[source] = item.score10;
	}
	return { values, seasonLabel, storedStatus: row.status, stored, notes };
}
