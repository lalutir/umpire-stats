// Tournaments, their days and day notes, as the owner manages them by hand (docs/decisions/0016).
// Nothing is deleted: a delete sets deleted_at, and a changed note keeps the old row. A tournament
// or day that live matches point at cannot be removed or moved away from under them.

import { and, asc, eq, isNull, ne } from 'drizzle-orm';
import type { Discipline } from '../../enums';
import { normalizeName } from '../../names';
import type { TournamentInput } from '../../tournament-form';
import { seasonLabelForDate } from '../../time';
import { AUDIT_ACTIONS } from '../auth/audit';
import type { Database, DbTransaction } from './revisions';
import {
	competition,
	match,
	season,
	tournament,
	tournamentDay,
	tournamentDayNote,
	venue
} from './schema';
import { auditChange, change, liveSeason, ManageError, type ManageContext } from './seasons';
import { hasLiveMatches, liveDayOn, liveTournament } from './tournament-link';

function load(tx: DbTransaction, id: string) {
	const row = liveTournament(tx, id);
	if (!row) throw new ManageError('_form', 'not_found');
	return row;
}

function loadDay(tx: DbTransaction, tournamentId: string, dayId: string) {
	load(tx, tournamentId);
	const row = tx
		.select()
		.from(tournamentDay)
		.where(
			and(
				eq(tournamentDay.id, dayId),
				eq(tournamentDay.tournamentId, tournamentId),
				isNull(tournamentDay.deletedAt)
			)
		)
		.get();
	if (!row) throw new ManageError('_form', 'not_found');
	return row;
}

/** The values of a tournament as stored, checked against the records they refer to. */
function checked(tx: DbTransaction, input: TournamentInput, selfId?: string) {
	if (!liveSeason(tx, input.season)) throw new ManageError('season', 'choice');
	if (
		input.venue &&
		!tx
			.select({ id: venue.id })
			.from(venue)
			.where(and(eq(venue.id, input.venue), isNull(venue.deletedAt)))
			.get()
	) {
		throw new ManageError('venue', 'choice');
	}
	if (input.competition) {
		const found = tx
			.select()
			.from(competition)
			.where(and(eq(competition.id, input.competition), isNull(competition.deletedAt)))
			.get();
		if (
			input.scope !== 'international' ||
			found?.scope !== 'international' ||
			found.seasonId !== input.season
		) {
			throw new ManageError('competition', 'wrong_competition');
		}
		const taken = tx
			.select({ id: tournament.id })
			.from(tournament)
			.where(
				and(
					eq(tournament.competitionId, input.competition),
					eq(tournament.seasonId, input.season),
					isNull(tournament.deletedAt),
					selfId ? ne(tournament.id, selfId) : undefined
				)
			)
			.get();
		if (taken) throw new ManageError('competition', 'competition_taken');
	}
	return {
		name: input.name,
		seasonId: input.season,
		discipline: input.discipline,
		scope: input.scope,
		venueId: input.venue,
		competitionId: input.competition
	};
}

export function createTournament(context: ManageContext, input: TournamentInput): string {
	return change(context, (tx, at) => {
		const now = at.toISOString();
		const { id } = tx
			.insert(tournament)
			.values({ ...checked(tx, input), createdAt: now, updatedAt: now })
			.returning({ id: tournament.id })
			.get();
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentCreated, 'tournament', id);
		return id;
	});
}

/** Saving the stored values writes nothing. */
export function updateTournament(context: ManageContext, id: string, input: TournamentInput): void {
	change(context, (tx, at) => {
		const current = load(tx, id);
		const wanted = checked(tx, input, id);
		const keys = Object.keys(wanted) as (keyof typeof wanted)[];
		if (keys.every((key) => wanted[key] === current[key])) return;
		if (wanted.seasonId !== current.seasonId) {
			if (hasLiveMatches(tx, 'tournamentId', id)) throw new ManageError('season', 'in_use');
			if (hasDayOutside(tx, id, wanted.seasonId)) {
				throw new ManageError('season', 'days_outside_season');
			}
		}
		tx.update(tournament)
			.set({ ...wanted, updatedAt: at.toISOString() })
			.where(eq(tournament.id, id))
			.run();
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentUpdated, 'tournament', id);
	});
}

export function softDeleteTournament(context: ManageContext, id: string): void {
	change(context, (tx, at) => {
		load(tx, id);
		if (hasLiveMatches(tx, 'tournamentId', id)) throw new ManageError('_form', 'in_use');
		const now = at.toISOString();
		tx.update(tournament)
			.set({ deletedAt: now, updatedAt: now })
			.where(eq(tournament.id, id))
			.run();
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentDeleted, 'tournament', id);
	});
}

/** Does a live day of the tournament fall outside this season? */
function hasDayOutside(tx: DbTransaction, tournamentId: string, seasonId: string): boolean {
	const label = seasonLabel(tx, seasonId);
	return tx
		.select({ date: tournamentDay.dayDate })
		.from(tournamentDay)
		.where(and(eq(tournamentDay.tournamentId, tournamentId), isNull(tournamentDay.deletedAt)))
		.all()
		.some((day) => seasonLabelForDate(day.date) !== label);
}

const seasonLabel = (tx: DbTransaction, id: string) =>
	tx.select({ label: season.label }).from(season).where(eq(season.id, id)).get()?.label;

/** A day must lie in the season of its tournament and be the only one on its date. */
function checkDate(tx: DbTransaction, tournamentId: string, date: string) {
	const row = load(tx, tournamentId);
	if (seasonLabel(tx, row.seasonId) !== seasonLabelForDate(date))
		throw new ManageError('date', 'day_season');
	if (liveDayOn(tx, tournamentId, date)) throw new ManageError('date', 'day_exists');
}

export function addDay(context: ManageContext, tournamentId: string, date: string): string {
	return change(context, (tx, at) => {
		checkDate(tx, tournamentId, date);
		const now = at.toISOString();
		const { id } = tx
			.insert(tournamentDay)
			.values({ tournamentId, dayDate: date, createdAt: now, updatedAt: now })
			.returning({ id: tournamentDay.id })
			.get();
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentDayCreated, 'tournament_day', id);
		return id;
	});
}

export function updateDay(
	context: ManageContext,
	tournamentId: string,
	dayId: string,
	date: string
): void {
	change(context, (tx, at) => {
		const day = loadDay(tx, tournamentId, dayId);
		if (day.dayDate === date) return;
		if (hasLiveMatches(tx, 'tournamentDayId', dayId)) {
			throw new ManageError('date', 'day_in_use');
		}
		checkDate(tx, tournamentId, date);
		tx.update(tournamentDay)
			.set({ dayDate: date, updatedAt: at.toISOString() })
			.where(eq(tournamentDay.id, dayId))
			.run();
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentDayUpdated, 'tournament_day', dayId);
	});
}

export function softDeleteTournamentDay(
	context: ManageContext,
	tournamentId: string,
	dayId: string
): void {
	change(context, (tx, at) => {
		loadDay(tx, tournamentId, dayId);
		if (hasLiveMatches(tx, 'tournamentDayId', dayId)) {
			throw new ManageError('_form', 'day_in_use');
		}
		const now = at.toISOString();
		tx.update(tournamentDay)
			.set({ deletedAt: now, updatedAt: now })
			.where(eq(tournamentDay.id, dayId))
			.run();
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentDayDeleted, 'tournament_day', dayId);
	});
}

/** Replaces the note of a day; the old row is kept as deleted. '' clears it. */
export function setDayNote(
	context: ManageContext,
	tournamentId: string,
	dayId: string,
	body: string
): void {
	change(context, (tx, at) => {
		loadDay(tx, tournamentId, dayId);
		const live = and(
			eq(tournamentDayNote.tournamentDayId, dayId),
			isNull(tournamentDayNote.deletedAt)
		);
		const existing = tx.select().from(tournamentDayNote).where(live).get();
		if ((existing?.body ?? '') === body) return;
		const now = at.toISOString();
		if (existing) {
			tx.update(tournamentDayNote).set({ deletedAt: now, updatedAt: now }).where(live).run();
		}
		if (body) {
			tx.insert(tournamentDayNote)
				.values({ tournamentDayId: dayId, body, createdAt: now, updatedAt: now })
				.run();
		}
		auditChange(tx, context, at, AUDIT_ACTIONS.tournamentDayUpdated, 'tournament_day', dayId);
	});
}

export interface TournamentRow {
	id: string;
	name: string;
	seasonId: string;
	seasonLabel: string;
	discipline: string | null;
	scope: string;
	venueId: string | null;
	venueName: string | null;
	competitionId: string | null;
	/** Live days, oldest first. */
	days: { id: string; date: string }[];
}

/** Live tournaments, newest season first and by their first day. */
/**
 * The tournaments with their days up to today and their live matches, for the season report. A day
 * that is only planned is no tournament day yet.
 */
export function reportTournaments(db: Database, today: string) {
	const names = new Map(
		db
			.select({ id: competition.id, name: competition.name })
			.from(competition)
			.all()
			.map((row) => [row.id, row.name])
	);
	const links = db
		.select({ id: match.id, tournamentId: match.tournamentId })
		.from(match)
		.where(isNull(match.deletedAt))
		.all();
	return listTournaments(db).map((row) => {
		const linkedName = row.competitionId ? names.get(row.competitionId) : undefined;
		return {
			id: row.id,
			name: row.name,
			season: row.seasonLabel,
			discipline: row.discipline as Discipline | null,
			competitionKey: linkedName === undefined ? null : normalizeName(linkedName),
			days: row.days.map((day) => day.date).filter((date) => date <= today),
			matchIds: links.filter((link) => link.tournamentId === row.id).map((link) => link.id)
		};
	});
}

export function listTournaments(db: Database): TournamentRow[] {
	const days = db
		.select()
		.from(tournamentDay)
		.where(isNull(tournamentDay.deletedAt))
		.orderBy(asc(tournamentDay.dayDate))
		.all();
	return db
		.select({
			id: tournament.id,
			name: tournament.name,
			seasonId: tournament.seasonId,
			seasonLabel: season.label,
			discipline: tournament.discipline,
			scope: tournament.scope,
			venueId: tournament.venueId,
			venueName: venue.name,
			competitionId: tournament.competitionId
		})
		.from(tournament)
		.innerJoin(season, eq(season.id, tournament.seasonId))
		.leftJoin(venue, eq(venue.id, tournament.venueId))
		.where(isNull(tournament.deletedAt))
		.all()
		.map((row) => ({
			...row,
			days: days
				.filter((day) => day.tournamentId === row.id)
				.map((day) => ({ id: day.id, date: day.dayDate }))
		}))
		.sort(
			(a, b) =>
				b.seasonLabel.localeCompare(a.seasonLabel) ||
				(b.days[0]?.date ?? '').localeCompare(a.days[0]?.date ?? '') ||
				a.name.localeCompare(b.name, 'nl')
		);
}
