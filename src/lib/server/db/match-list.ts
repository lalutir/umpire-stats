// The match overview: what the list page's query string asks for, the matches that answer it, and
// the choices its filters offer. The list is not paginated: one owner has a few hundred matches.

import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import {
	COMPETITION_SCOPES,
	DISCIPLINES,
	MATCH_ROLES,
	MATCH_STATUSES,
	type CompetitionScope,
	type Discipline,
	type MatchRole,
	type MatchStatus
} from '../../enums';
import { cleanName, normalizeName } from '../../names';
import { isUuidV7 } from '../../uuid';
import { listSeasonOptions, MAX_COMPETITION_NAME } from './bulk-edit';
import type { AppDatabase } from './client';
import { competition, match, person, season, team, venue } from './schema';
import { notDeleted } from './soft-delete';

export const LIST_SORTS = ['date', 'season', 'competition', 'partner', 'status'] as const;
export type ListSort = (typeof LIST_SORTS)[number];
export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export interface ListQuery {
	season?: string;
	discipline?: Discipline;
	/** A competition name: the same competition has a row per season. */
	competition?: string;
	scope?: CompetitionScope;
	/** Home or away. */
	team?: string;
	venue?: string;
	partner?: string;
	role?: MatchRole;
	status?: MatchStatus;
	/** Only the soft deleted matches, instead of only the others. */
	deleted: boolean;
	sort: ListSort;
	dir: SortDirection;
}

function oneOf<T extends string>(values: readonly T[], value: string | null): T | undefined {
	return values.find((candidate) => candidate === value);
}

/** Reads the query string. A value that means nothing is dropped, never an error. */
export function parseListQuery(params: URLSearchParams): ListQuery {
	const id = (name: string) => {
		const value = params.get(name);
		return isUuidV7(value) ? value : undefined;
	};
	const name = cleanName(params.get('competition') ?? '');
	const sort = oneOf(LIST_SORTS, params.get('sort')) ?? 'date';
	return {
		season: id('season'),
		discipline: oneOf(DISCIPLINES, params.get('discipline')),
		competition: name && name.length <= MAX_COMPETITION_NAME ? name : undefined,
		scope: oneOf(COMPETITION_SCOPES, params.get('scope')),
		team: id('team'),
		venue: id('venue'),
		partner: id('partner'),
		role: oneOf(MATCH_ROLES, params.get('role')),
		status: oneOf(MATCH_STATUSES, params.get('status')),
		deleted: params.get('deleted') === '1',
		sort,
		// Newest first for time, A to Z for names.
		dir:
			oneOf(SORT_DIRECTIONS, params.get('dir')) ??
			(sort === 'date' || sort === 'season' ? 'desc' : 'asc')
	};
}

export interface ListItem {
	id: string;
	date: string | null;
	status: MatchStatus;
	discipline: Discipline | null;
	/** The competition's scope; without a competition, the match's own. */
	scope: CompetitionScope;
	season: string;
	competition: string | null;
	partner: string | null;
	venue: string | null;
	/** Team names, or countries for an international match. */
	home: string | null;
	away: string | null;
}

const STATUS_ORDER: readonly MatchStatus[] = ['scheduled', 'played', 'cancelled'];

function sortKey(item: ListItem, sort: ListSort): string | number | null {
	if (sort === 'status') return STATUS_ORDER.indexOf(item.status);
	return item[sort];
}

/** Unknown values go last in both directions; equal ones newest first. */
function compare(a: ListItem, b: ListItem, { sort, dir }: ListQuery): number {
	const left = sortKey(a, sort);
	const right = sortKey(b, sort);
	if (left !== right) {
		if (left === null) return 1;
		if (right === null) return -1;
		const order =
			typeof left === 'number'
				? left - (right as number)
				: left.localeCompare(right as string, 'nl', { sensitivity: 'base' });
		if (order !== 0) return dir === 'asc' ? order : -order;
	}
	return (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id);
}

export function listMatchOverview(db: AppDatabase, query: ListQuery): ListItem[] {
	const home = alias(team, 'home_team');
	const away = alias(team, 'away_team');
	const competitionIds = () => {
		const wanted = normalizeName(query.competition!);
		return db
			.select({ id: competition.id, name: competition.name })
			.from(competition)
			.all()
			.filter((row) => normalizeName(row.name) === wanted)
			.map((row) => row.id);
	};
	const rows = db
		.select({
			match,
			season: season.label,
			competition: competition.name,
			competitionScope: competition.scope,
			partner: person.displayName,
			venue: venue.name,
			home: home.name,
			away: away.name
		})
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.leftJoin(person, eq(person.id, match.partnerId))
		.leftJoin(venue, eq(venue.id, match.venueId))
		.leftJoin(home, eq(home.id, match.homeTeamId))
		.leftJoin(away, eq(away.id, match.awayTeamId))
		.where(
			and(
				query.deleted ? isNotNull(match.deletedAt) : notDeleted(match),
				query.season ? eq(match.seasonId, query.season) : undefined,
				query.discipline ? eq(match.discipline, query.discipline) : undefined,
				query.competition ? inArray(match.competitionId, competitionIds()) : undefined,
				query.scope
					? sql`coalesce(${competition.scope}, ${match.scope}) = ${query.scope}`
					: undefined,
				query.team
					? or(eq(match.homeTeamId, query.team), eq(match.awayTeamId, query.team))
					: undefined,
				query.venue ? eq(match.venueId, query.venue) : undefined,
				query.partner ? eq(match.partnerId, query.partner) : undefined,
				query.role ? eq(match.role, query.role) : undefined,
				query.status ? eq(match.status, query.status) : undefined
			)
		)
		.all();
	return rows
		.map((row): ListItem => {
			const international = row.match.scope === 'international';
			return {
				id: row.match.id,
				date: row.match.matchDate,
				status: row.match.status as MatchStatus,
				discipline: row.match.discipline as Discipline | null,
				scope: (row.competitionScope ?? row.match.scope) as CompetitionScope,
				season: row.season,
				competition: row.competition,
				partner: row.partner,
				venue: row.venue,
				home: international ? row.match.homeCountry : row.home,
				away: international ? row.match.awayCountry : row.away
			};
		})
		.sort((a, b) => compare(a, b, query));
}

export interface Option {
	value: string;
	label: string;
}

export interface FilterOptions {
	seasons: Option[];
	competitions: Option[];
	teams: Option[];
	venues: Option[];
	partners: Option[];
}

const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, 'nl');

export function listFilterOptions(db: AppDatabase): FilterOptions {
	const named = (rows: Array<{ id: string; name: string }>) =>
		rows.map((row) => ({ value: row.id, label: row.name })).sort(byLabel);
	const competitions = new Map<string, string>();
	for (const { name } of db
		.select({ name: competition.name })
		.from(competition)
		.where(notDeleted(competition))
		.all()) {
		competitions.set(normalizeName(name), name);
	}
	return {
		seasons: listSeasonOptions(db).map((row) => ({ value: row.id, label: row.label })),
		competitions: [...competitions.values()]
			.map((name) => ({ value: name, label: name }))
			.sort(byLabel),
		teams: named(
			db.select({ id: team.id, name: team.name }).from(team).where(notDeleted(team)).all()
		),
		venues: named(
			db.select({ id: venue.id, name: venue.name }).from(venue).where(notDeleted(venue)).all()
		),
		partners: named(
			db
				.select({ id: person.id, name: person.displayName })
				.from(person)
				.where(notDeleted(person))
				.all()
		)
	};
}
