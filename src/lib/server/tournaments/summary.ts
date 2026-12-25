// What the tournament page shows: the live matches of a tournament by day, with their card totals,
// partners, grades and feedback. An international tournament's grade and note are read through its
// competition and season, so they appear once and are never copied.

import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database } from '../db/revisions';
import {
	competition,
	feedbackEntry,
	match,
	matchGrade,
	matchNote,
	person,
	team,
	tournamentDay,
	tournamentDayNote
} from '../db/schema';
import { findTournamentGrade, findTournamentNote } from '../import/entities';

export interface CardMatch {
	partner: string | null;
	cardsGreen: number | null;
	cardsYellow: number | null;
	cardsRed: number | null;
}

export interface Totals {
	/** Sums over the matches whose three colours are all known; unknown is not zero. */
	cards: { green: number; yellow: number; red: number; known: number; total: number };
	/** Most matches first, then by name. */
	partners: { name: string; count: number }[];
}

export function totals(matches: readonly CardMatch[]): Totals {
	const cards = { green: 0, yellow: 0, red: 0, known: 0, total: matches.length };
	const partners = new Map<string, number>();
	for (const { partner, cardsGreen, cardsYellow, cardsRed } of matches) {
		if (cardsGreen !== null && cardsYellow !== null && cardsRed !== null) {
			cards.green += cardsGreen;
			cards.yellow += cardsYellow;
			cards.red += cardsRed;
			cards.known += 1;
		}
		if (partner) partners.set(partner, (partners.get(partner) ?? 0) + 1);
	}
	return {
		cards,
		partners: [...partners]
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'nl'))
	};
}

/** The live matches of a tournament with everything the page shows, by date and kick-off. */
export function tournamentMatches(db: Database, tournamentId: string) {
	const teams = new Map(
		db
			.select({ id: team.id, name: team.name })
			.from(team)
			.all()
			.map((row) => [row.id, row.name])
	);
	const rows = db
		.select({
			id: match.id,
			dayId: match.tournamentDayId,
			date: match.matchDate,
			scope: match.scope,
			homeTeamId: match.homeTeamId,
			awayTeamId: match.awayTeamId,
			homeCountry: match.homeCountry,
			awayCountry: match.awayCountry,
			competition: competition.name,
			round: match.round,
			partner: person.displayName,
			cardsGreen: match.cardsGreen,
			cardsYellow: match.cardsYellow,
			cardsRed: match.cardsRed,
			notes: match.notes
		})
		.from(match)
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.leftJoin(person, eq(person.id, match.partnerId))
		.where(and(eq(match.tournamentId, tournamentId), isNull(match.deletedAt)))
		.orderBy(asc(match.matchDate), asc(match.kickoffAt), asc(match.seqInSeason), asc(match.id))
		.all();
	const ids = rows.map((row) => row.id);
	const grades = db
		.select()
		.from(matchGrade)
		.where(and(inArray(matchGrade.matchId, ids), isNull(matchGrade.deletedAt)))
		.orderBy(asc(matchGrade.source))
		.all();
	const notes = db
		.select()
		.from(matchNote)
		.where(and(inArray(matchNote.matchId, ids), isNull(matchNote.deletedAt)))
		.orderBy(asc(matchNote.source))
		.all()
		.filter((note) => note.body !== '');
	const entries = db
		.select()
		.from(feedbackEntry)
		.where(and(inArray(feedbackEntry.matchId, ids), isNull(feedbackEntry.deletedAt)))
		.orderBy(asc(feedbackEntry.entryDate), asc(feedbackEntry.id))
		.all();
	return rows.map(({ homeTeamId, awayTeamId, homeCountry, awayCountry, scope, ...row }) => {
		const international = scope === 'international';
		return {
			...row,
			home: (international ? homeCountry : teams.get(homeTeamId ?? '')) ?? null,
			away: (international ? awayCountry : teams.get(awayTeamId ?? '')) ?? null,
			grades: grades.filter((grade) => grade.matchId === row.id),
			feedbackNotes: notes.filter((note) => note.matchId === row.id),
			entries: entries.filter((entry) => entry.matchId === row.id)
		};
	});
}

/** The live days of a tournament with their notes, oldest first. */
export function tournamentDays(db: Database, tournamentId: string) {
	return db
		.select({ id: tournamentDay.id, date: tournamentDay.dayDate, note: tournamentDayNote.body })
		.from(tournamentDay)
		.leftJoin(
			tournamentDayNote,
			and(
				eq(tournamentDayNote.tournamentDayId, tournamentDay.id),
				isNull(tournamentDayNote.deletedAt)
			)
		)
		.where(and(eq(tournamentDay.tournamentId, tournamentId), isNull(tournamentDay.deletedAt)))
		.orderBy(asc(tournamentDay.dayDate))
		.all();
}

/** The grade and note of the international competition a tournament is linked to. */
export function internationalFeedback(
	db: Database,
	competitionId: string | null,
	seasonId: string
): { grade: number | null; note: string | null } {
	if (!competitionId) return { grade: null, note: null };
	return {
		grade: findTournamentGrade(db, competitionId, seasonId)?.score10 ?? null,
		note: findTournamentNote(db, competitionId, seasonId)?.body ?? null
	};
}
