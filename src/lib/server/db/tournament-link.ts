// The link between a match and its tournament and day (match.tournament_id, tournament_day_id).
// The foreign keys only say the rows exist, so every write of a match passes through resolveLink,
// which never creates a row. A day is only created by the explicit ensureDay.

import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from './revisions';
import { match, tournament, tournamentDay } from './schema';

export interface TournamentLink {
	tournamentId: string | null;
	tournamentDayId: string | null;
}

/** The tournament or day that was asked for does not fit the match. */
export class LinkError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'LinkError';
	}
}

export function liveTournament(db: Database, id: string) {
	return db
		.select()
		.from(tournament)
		.where(and(eq(tournament.id, id), isNull(tournament.deletedAt)))
		.get();
}

/** Do live matches point at this tournament or day? */
export function hasLiveMatches(
	db: Database,
	column: 'tournamentId' | 'tournamentDayId',
	id: string
): boolean {
	return !!db
		.select({ id: match.id })
		.from(match)
		.where(and(eq(match[column], id), isNull(match.deletedAt)))
		.get();
}

/** The live day of a tournament on a date. */
export function liveDayOn(db: Database, tournamentId: string, date: string) {
	return db
		.select()
		.from(tournamentDay)
		.where(
			and(
				eq(tournamentDay.tournamentId, tournamentId),
				eq(tournamentDay.dayDate, date),
				isNull(tournamentDay.deletedAt)
			)
		)
		.get();
}

/**
 * The link a match should have. `explicit` marks the values the caller is setting now: a bad one
 * of those is refused (LinkError). A stored value that no longer fits (the date or season changed,
 * or the tournament or day was deleted) moves to the live day of the match date, or is cleared.
 */
export function resolveLink(
	db: Database,
	match: { seasonId: string; matchDate: string | null } & TournamentLink,
	explicit: { tournament: boolean; day: boolean }
): TournamentLink {
	const none = { tournamentId: null, tournamentDayId: null };
	const { tournamentId, tournamentDayId } = match;
	if (!tournamentId) {
		if (explicit.day && tournamentDayId) throw new LinkError('A day needs its tournament');
		return none;
	}
	const found = liveTournament(db, tournamentId);
	if (!found || found.seasonId !== match.seasonId) {
		if (explicit.tournament || explicit.day) {
			throw new LinkError('No such tournament in the season of the match');
		}
		return none;
	}
	if (!tournamentDayId) return { tournamentId, tournamentDayId: null };

	const day = db.select().from(tournamentDay).where(eq(tournamentDay.id, tournamentDayId)).get();
	const fits =
		day !== undefined &&
		day.deletedAt === null &&
		day.tournamentId === tournamentId &&
		day.dayDate === match.matchDate;
	if (fits) return { tournamentId, tournamentDayId };
	if (explicit.day) throw new LinkError('The day does not fit the tournament and the match date');
	const moved = match.matchDate ? liveDayOn(db, tournamentId, match.matchDate) : undefined;
	return { tournamentId, tournamentDayId: moved?.id ?? null };
}

/** The live day of a tournament on a date, created when there is none yet. */
export function ensureDay(
	db: Database,
	tournamentId: string,
	date: string,
	now: string
): { id: string; created: boolean } {
	const existing = liveDayOn(db, tournamentId, date);
	if (existing) return { id: existing.id, created: false };
	const { id } = db
		.insert(tournamentDay)
		.values({ tournamentId, dayDate: date, createdAt: now, updatedAt: now })
		.returning({ id: tournamentDay.id })
		.get();
	return { id, created: true };
}
