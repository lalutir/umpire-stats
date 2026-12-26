// Loads what the statistics count: live played matches, their live grades and notes, and the live
// tournament grades and notes. One owner has a few hundred matches, so everything is read at once.

import { and, asc, eq, isNotNull, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type {
	ClassGroup,
	CompetitionScope,
	Discipline,
	FormVersion,
	GradeSource,
	MatchScope,
	TournamentGradeSource
} from '../../enums';
import { cleanName, normalizeName } from '../../names';
import type { MatchFact, TeamRef, TournamentFact, TournamentNoteFact } from '../stats/types';
import type { AppDatabase } from './client';
import {
	competition,
	importRow,
	importRun,
	match,
	matchGrade,
	matchNote,
	person,
	season,
	team,
	tournamentGrade,
	tournamentNote,
	venue
} from './schema';
import { notDeleted } from './soft-delete';

const counted = () => and(notDeleted(match), eq(match.status, 'played'));

function teamRef(
	row: { id: string; name: string; clubName: string | null } | null
): TeamRef | null {
	if (!row) return null;
	const clubName = row.clubName ?? row.name;
	return { key: row.id, name: row.name, clubKey: normalizeName(clubName), clubName };
}

/** A country stands for itself as team and as club. */
function countryRef(country: string | null): TeamRef | null {
	const name = cleanName(country ?? '');
	if (!name) return null;
	const key = `c:${normalizeName(name)}`;
	return { key, name, clubKey: key, clubName: name };
}

/** Venues are grouped by name, so two spellings of one venue count together. */
function venueRef(venueName: string | null): MatchFact['venue'] {
	const name = cleanName(venueName ?? '');
	return name ? { key: normalizeName(name), name } : null;
}

/**
 * The matches whose imported result had a bracketed score (a shoot-out), with the score in front of
 * it. Read from the raw rows of applied PDF runs, feedback forms and tournament reports alike; an
 * undone row says nothing any more.
 */
function shootoutScores(db: AppDatabase): Map<string, Set<string>> {
	const rows = db
		.select({ matchId: importRow.matchId, raw: importRow.rawJson })
		.from(importRow)
		.innerJoin(importRun, eq(importRun.id, importRow.runId))
		.where(
			and(
				eq(importRun.source, 'refassist_pdf'),
				eq(importRun.status, 'applied'),
				ne(importRow.status, 'undone'),
				notDeleted(importRow),
				isNotNull(importRow.matchId)
			)
		)
		.all();
	const scores = new Map<string, Set<string>>();
	for (const { matchId, raw } of rows) {
		const stored = JSON.parse(raw) as {
			parsed?: { match?: { result?: string | null } };
			assignment?: { result?: string | null };
		};
		const result = stored.parsed?.match?.result ?? stored.assignment?.result;
		const main = result?.includes('(') ? /^\s*(\d+)\s*-\s*(\d+)/.exec(result) : null;
		if (!main) continue;
		const found = scores.get(matchId!) ?? new Set<string>();
		scores.set(matchId!, found.add(`${Number(main[1])}-${Number(main[2])}`));
	}
	return scores;
}

export function loadStatsFacts(db: AppDatabase): {
	matches: MatchFact[];
	tournaments: TournamentFact[];
	tournamentNotes: TournamentNoteFact[];
} {
	const home = alias(team, 'home_team');
	const away = alias(team, 'away_team');
	const shootouts = shootoutScores(db);

	const grades = new Map<string, MatchFact['grades']>();
	for (const row of db
		.select({
			matchId: matchGrade.matchId,
			source: matchGrade.source,
			score10: matchGrade.score10,
			formVersion: matchGrade.formVersion,
			itemScoresJson: matchGrade.itemScoresJson,
			author: matchGrade.authorName
		})
		.from(matchGrade)
		.innerJoin(match, eq(match.id, matchGrade.matchId))
		.where(and(notDeleted(matchGrade), counted()))
		.all()) {
		const list = grades.get(row.matchId) ?? [];
		grades.set(row.matchId, list);
		list.push({
			source: row.source as GradeSource,
			score10: row.score10,
			formVersion: row.formVersion as FormVersion | null,
			itemScores: row.itemScoresJson === null ? null : JSON.parse(row.itemScoresJson),
			author: row.author
		});
	}

	const notes = new Map<string, NonNullable<MatchFact['notes']>>();
	for (const row of db
		.select({
			matchId: matchNote.matchId,
			source: matchNote.source,
			body: matchNote.body,
			author: matchNote.authorName
		})
		.from(matchNote)
		.innerJoin(match, eq(match.id, matchNote.matchId))
		.where(and(notDeleted(matchNote), ne(matchNote.body, ''), counted()))
		.all()) {
		const list = notes.get(row.matchId) ?? [];
		notes.set(row.matchId, list);
		list.push({ source: row.source as GradeSource, body: row.body, author: row.author });
	}

	const matches = db
		.select({
			match,
			season: season.label,
			competition: competition.name,
			competitionScope: competition.scope,
			competitionLevel: competition.level,
			competitionGroup: competition.classGroup,
			partner: person.displayName,
			venue: venue.name,
			home: { id: home.id, name: home.name, clubName: home.clubName },
			away: { id: away.id, name: away.name, clubName: away.clubName }
		})
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.leftJoin(person, eq(person.id, match.partnerId))
		.leftJoin(venue, eq(venue.id, match.venueId))
		.leftJoin(home, eq(home.id, match.homeTeamId))
		.leftJoin(away, eq(away.id, match.awayTeamId))
		.where(counted())
		.orderBy(asc(match.matchDate), asc(match.id))
		.all()
		.map((row): MatchFact => {
			const m = row.match;
			const international = m.scope === 'international';
			return {
				id: m.id,
				seasonId: m.seasonId,
				season: row.season,
				scope: m.scope as MatchScope,
				discipline: m.discipline as Discipline | null,
				date: m.matchDate,
				kickoffAt: m.kickoffAt,
				venue: venueRef(row.venue),
				hall: cleanName(m.hallOrPitch ?? '') || null,
				round: cleanName(m.round ?? '') || null,
				classLabel: m.classLabel,
				competitionName: row.competition,
				competitionScope: (row.competitionScope ?? m.scope) as CompetitionScope,
				competitionLevel: row.competitionLevel,
				competitionGroup: row.competitionGroup as ClassGroup | null,
				category: m.category,
				home: international ? countryRef(m.homeCountry) : teamRef(row.home),
				away: international ? countryRef(m.awayCountry) : teamRef(row.away),
				homeScore: m.homeScore,
				awayScore: m.awayScore,
				cards: { green: m.cardsGreen, yellow: m.cardsYellow, red: m.cardsRed },
				partner: m.partnerId ? { id: m.partnerId, name: row.partner! } : null,
				grades: grades.get(m.id) ?? [],
				notes: notes.get(m.id) ?? [],
				// A score corrected since the import is no longer the one the form showed.
				shootout: shootouts.get(m.id)?.has(`${m.homeScore}-${m.awayScore}`) ?? false
			};
		});

	const tournaments = db
		.select({
			competitionName: competition.name,
			seasonId: tournamentGrade.seasonId,
			season: season.label,
			source: tournamentGrade.source,
			score10: tournamentGrade.score10
		})
		.from(tournamentGrade)
		.innerJoin(competition, eq(competition.id, tournamentGrade.competitionId))
		.innerJoin(season, eq(season.id, tournamentGrade.seasonId))
		.where(notDeleted(tournamentGrade))
		.orderBy(asc(tournamentGrade.createdAt), asc(tournamentGrade.id))
		.all()
		.map((row) => ({ ...row, source: row.source as TournamentGradeSource }));

	const tournamentNotes = db
		.select({
			competitionName: competition.name,
			seasonId: tournamentNote.seasonId,
			season: season.label,
			body: tournamentNote.body
		})
		.from(tournamentNote)
		.innerJoin(competition, eq(competition.id, tournamentNote.competitionId))
		.innerJoin(season, eq(season.id, tournamentNote.seasonId))
		.where(notDeleted(tournamentNote))
		.orderBy(asc(tournamentNote.createdAt), asc(tournamentNote.id))
		.all();

	return { matches, tournaments, tournamentNotes };
}
