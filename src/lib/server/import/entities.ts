// Finding and creating the reference records an import points at: seasons, competitions, venues,
// teams and people, with the aliases that remember which spelling belongs to which record. All
// functions take a connection or a transaction handle. Nothing here deletes; an alias that is
// withdrawn gets deleted_at.

import { and, asc, eq, isNull } from 'drizzle-orm';
import { cleanName, nameSimilarity, normalizeName, splitTeamName } from '../../names';
import type { Database } from '../db/revisions';
import type { CompetitionScope } from '../../enums';
import {
	competition,
	person,
	personAlias,
	season,
	team,
	teamAlias,
	tournamentGrade,
	tournamentNote,
	venue,
	venueAlias
} from '../db/schema';

export type NameKind = 'person' | 'team';

export interface NameEntry {
	id: string;
	displayName: string;
	/** Normalised names and aliases that resolve to this record. */
	keys: string[];
}

export interface Candidate {
	id: string;
	displayName: string;
	/** 0 to 1, see nameSimilarity. */
	score: number;
}

/** Candidates below this similarity are not offered. */
export const CANDIDATE_THRESHOLD = 0.75;
const MAX_CANDIDATES = 4;

const INITIALS_SCORE = 0.9;
const INITIALS = /^(\p{L}\.)+$/u;

/**
 * True when one spelling is initials and surname ('x. surname') of the other ('Xander Surname'):
 * the first initial starts the first name and the surname words close the full name.
 */
export function initialsMatch(a: string, b: string): boolean {
	const match = (short: string[], full: string[]) => {
		const surname = short.slice(1);
		return (
			surname.length > 0 &&
			full.length > surname.length &&
			INITIALS.test(short[0]) &&
			!INITIALS.test(full[0]) &&
			full[0].startsWith(short[0][0]) &&
			surname.join(' ') === full.slice(-surname.length).join(' ')
		);
	};
	const left = normalizeName(a).split(' ');
	const right = normalizeName(b).split(' ');
	return match(left, right) || match(right, left);
}

/** 'x. surname': the first word is initials. */
function hasInitials(name: string): boolean {
	return INITIALS.test(normalizeName(name).split(' ')[0]);
}

/** The first name alone, or the surname alone, of a longer spelling. */
function isPartOfName(a: string, b: string): boolean {
	const [short, long] = [normalizeName(a).split(' '), normalizeName(b).split(' ')].sort(
		(x, y) => x.length - y.length
	);
	if (short.length === long.length) return false;
	const at = (offset: number) => short.every((word, i) => word === long[offset + i]);
	return at(0) || at(long.length - short.length);
}

/**
 * Could this printed name be that person? The same name, initials for the first name, or only the
 * first name or surname. A person known by a full name is judged on the full names, so that another
 * 'x. surname' is not let in by the initials. A hint, never proof: a link also needs the grades.
 */
function couldBe(name: string, entry: NameEntry): boolean {
	const full = entry.keys.filter((key) => !hasInitials(key));
	return (full.length > 0 ? full : entry.keys).some(
		(key) => key === normalizeName(name) || initialsMatch(name, key) || isPartOfName(name, key)
	);
}

/**
 * Every live person or team with the spellings that resolve to it. `before` is the state when the
 * index was built (what the owner sees when choosing); `find` also sees what was added since.
 */
export class NameIndex {
	private readonly byKey = new Map<string, NameEntry>();
	readonly before: NameEntry[];
	private readonly initials: boolean;

	/** `initials`: also offer 'x. surname' and 'Xander Surname' as each other (people only). */
	constructor(entries: NameEntry[], options: { initials?: boolean } = {}) {
		this.initials = options.initials ?? false;
		this.before = entries.map((entry) => ({ ...entry, keys: [...entry.keys] }));
		for (const entry of entries) this.register(entry);
	}

	private register(entry: NameEntry): void {
		for (const key of entry.keys) {
			if (!this.byKey.has(key)) this.byKey.set(key, entry);
		}
	}

	/** The record this spelling resolves to, or null. */
	find(name: string): NameEntry | null {
		return this.byKey.get(normalizeName(name)) ?? null;
	}

	add(entry: NameEntry): void {
		this.register(entry);
	}

	/** Forgets what was added since: the database was rolled back to `entries`. `before` stays. */
	reset(entries: NameEntry[]): void {
		this.byKey.clear();
		for (const entry of entries) this.register(entry);
	}

	addKey(id: string, name: string): void {
		const entry = [...this.byKey.values()].find((candidate) => candidate.id === id);
		const key = normalizeName(name);
		if (entry && !this.byKey.has(key)) {
			entry.keys.push(key);
			this.byKey.set(key, entry);
		}
	}

	/** The records that existed before the run and could be this colleague, see couldBe. */
	couldBe(name: string): string[] {
		return this.before.filter((entry) => couldBe(name, entry)).map((entry) => entry.id);
	}

	/** Is this printed name possibly the person with this id? See couldBe. */
	mayName(id: string, name: string): boolean {
		const entry = this.before.find((candidate) => candidate.id === id);
		return !!entry && couldBe(name, entry);
	}

	/**
	 * The one person known only as 'x. surname' (a RefAssist page) that this full name spells, or
	 * null when there is none or more than one. Only for an index with `initials`.
	 */
	initialsTwin(name: string): string | null {
		if (!this.initials || hasInitials(name)) return null;
		const twins = this.before.filter(
			(entry) =>
				entry.keys.every(hasInitials) && entry.keys.some((key) => initialsMatch(name, key))
		);
		return twins.length === 1 ? twins[0].id : null;
	}

	/** Records that existed before the run and look like this name (never the exact match). */
	candidates(name: string): Candidate[] {
		return this.before
			.map((entry) => ({
				id: entry.id,
				displayName: entry.displayName,
				score: Math.max(
					...entry.keys.map((key) =>
						this.initials && initialsMatch(name, key)
							? Math.max(INITIALS_SCORE, nameSimilarity(name, key))
							: nameSimilarity(name, key)
					),
					0
				)
			}))
			.filter((candidate) => candidate.score >= CANDIDATE_THRESHOLD && candidate.score < 1)
			.sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName))
			.slice(0, MAX_CANDIDATES);
	}
}

export function loadPersonEntries(db: Database): NameEntry[] {
	const entries = new Map<string, NameEntry>();
	for (const row of db.select().from(person).where(isNull(person.deletedAt)).all()) {
		entries.set(row.id, {
			id: row.id,
			displayName: row.displayName,
			keys: [normalizeName(row.displayName), row.normalizedName].filter(
				(key, index, all) => all.indexOf(key) === index
			)
		});
	}
	for (const row of db.select().from(personAlias).where(isNull(personAlias.deletedAt)).all()) {
		entries.get(row.personId)?.keys.push(row.normalizedAlias);
	}
	return [...entries.values()];
}

export function loadTeamEntries(db: Database): NameEntry[] {
	const entries = new Map<string, NameEntry>();
	for (const row of db.select().from(team).where(isNull(team.deletedAt)).all()) {
		entries.set(row.id, { id: row.id, displayName: row.name, keys: [normalizeName(row.name)] });
	}
	for (const row of db.select().from(teamAlias).where(isNull(teamAlias.deletedAt)).all()) {
		entries.get(row.teamId)?.keys.push(normalizeName(row.alias));
	}
	return [...entries.values()];
}

export function createPerson(db: Database, name: string, now: string): NameEntry {
	const displayName = cleanName(name);
	const row = db
		.insert(person)
		.values({ displayName, normalizedName: normalizeName(displayName), createdAt: now, updatedAt: now })
		.returning()
		.get();
	return { id: row.id, displayName, keys: [normalizeName(displayName)] };
}

export function createTeam(db: Database, name: string, now: string): NameEntry {
	const displayName = cleanName(name);
	const { clubName, teamCode } = splitTeamName(displayName);
	const row = db
		.insert(team)
		.values({ name: displayName, clubName, teamCode, createdAt: now, updatedAt: now })
		.returning()
		.get();
	return { id: row.id, displayName, keys: [normalizeName(displayName)] };
}

/** Remembers that `alias` is another spelling of the person. Returns the alias row id. */
export function createPersonAlias(db: Database, personId: string, alias: string, now: string) {
	return db
		.insert(personAlias)
		.values({
			personId,
			alias: cleanName(alias),
			normalizedAlias: normalizeName(alias),
			createdAt: now,
			updatedAt: now
		})
		.returning({ id: personAlias.id })
		.get().id;
}

export function createTeamAlias(db: Database, teamId: string, alias: string, now: string) {
	return db
		.insert(teamAlias)
		.values({ teamId, alias: cleanName(alias), createdAt: now, updatedAt: now })
		.returning({ id: teamAlias.id })
		.get().id;
}

export function createVenueAlias(db: Database, venueId: string, alias: string, now: string) {
	return db
		.insert(venueAlias)
		.values({ venueId, alias: cleanName(alias), createdAt: now, updatedAt: now })
		.returning({ id: venueAlias.id })
		.get().id;
}

/** Sets deleted_at on an alias (an undo withdraws what the run learned). */
export function softDeleteAlias(
	db: Database,
	table: 'person_alias' | 'team_alias' | 'venue_alias',
	id: string,
	now: string
): void {
	if (table === 'venue_alias') {
		db.update(venueAlias)
			.set({ deletedAt: now, updatedAt: now })
			.where(and(eq(venueAlias.id, id), isNull(venueAlias.deletedAt)))
			.run();
	} else if (table === 'person_alias') {
		db.update(personAlias)
			.set({ deletedAt: now, updatedAt: now })
			.where(and(eq(personAlias.id, id), isNull(personAlias.deletedAt)))
			.run();
	} else {
		db.update(teamAlias)
			.set({ deletedAt: now, updatedAt: now })
			.where(and(eq(teamAlias.id, id), isNull(teamAlias.deletedAt)))
			.run();
	}
}

/** The season with this label ('2026-2027'), created (1 August to 31 July) when it is new. */
export function findOrCreateSeason(db: Database, label: string, now: string): string {
	const existing = db
		.select({ id: season.id })
		.from(season)
		.where(and(eq(season.label, label), isNull(season.deletedAt)))
		.get();
	if (existing) return existing.id;
	const [from, to] = label.split('-').map(Number);
	return db
		.insert(season)
		.values({
			label,
			startDate: `${from}-08-01`,
			endDate: `${to}-07-31`,
			createdAt: now,
			updatedAt: now
		})
		.returning({ id: season.id })
		.get().id;
}

/**
 * The competition with this name in the season, created in the asked scope when there is none
 * (national by default: the class without poule; an international tournament for the Excel import).
 * A competition can be played outdoor and indoor, so the discipline stays open on the competition.
 *
 * A tournament is found by its normalised name (case, accents, spacing), the rule the tournament
 * grouping and the re-import compare use too: 'Euro Cup' and 'euro  cup' are one competition.
 * The local scopes (national, district, other) are one pool, so a hand-made district competition is
 * not duplicated as a national one: the exact name in the asked scope, then the normalised name in
 * that scope, then in the other local scopes. Archived competitions are found too.
 */
export function findOrCreateCompetition(
	db: Database,
	name: string,
	seasonId: string,
	now: string,
	scope: CompetitionScope = 'national'
): string {
	const rows = db
		.select({ id: competition.id, name: competition.name, scope: competition.scope })
		.from(competition)
		.where(and(eq(competition.seasonId, seasonId), isNull(competition.deletedAt)))
		.orderBy(asc(competition.createdAt), asc(competition.id))
		.all();
	const local = scope !== 'international';
	const inScope = rows.filter((row) => row.scope === scope);
	const wanted = normalizeName(name);
	const sameName = (row: { name: string }) => normalizeName(row.name) === wanted;
	const existing =
		(local ? inScope.find((row) => row.name === name) : undefined) ??
		inScope.find(sameName) ??
		(local ? rows.find((row) => row.scope !== 'international' && sameName(row)) : undefined);
	if (existing) return existing.id;
	return db
		.insert(competition)
		.values({ name, scope, seasonId, createdAt: now, updatedAt: now })
		.returning({ id: competition.id })
		.get().id;
}

/**
 * The live venue with this name or alias (compared without case and accents). A venue's own name
 * goes before another venue's alias.
 */
export function findVenue(db: Database, name: string) {
	const key = normalizeName(name);
	const venues = db.select().from(venue).where(isNull(venue.deletedAt)).all();
	const aliased = () =>
		db
			.select()
			.from(venueAlias)
			.where(isNull(venueAlias.deletedAt))
			.all()
			.filter((row) => normalizeName(row.alias) === key)
			.map((row) => venues.find((entry) => entry.id === row.venueId))
			.find(Boolean);
	return venues.find((row) => normalizeName(row.name) === key) ?? aliased() ?? null;
}

/** The venue of findVenue, created when it is new. A known venue without a city gets this one. */
export function findOrCreateVenue(
	db: Database,
	name: string,
	city: string | null,
	now: string
): string {
	const existing = findVenue(db, name);
	if (existing) {
		if (existing.city === null && city) {
			db.update(venue).set({ city, updatedAt: now }).where(eq(venue.id, existing.id)).run();
		}
		return existing.id;
	}
	return db
		.insert(venue)
		.values({ name: cleanName(name), city, createdAt: now, updatedAt: now })
		.returning({ id: venue.id })
		.get().id;
}

/** The live tournament grade of the competition and season from this source (committee by default). */
export function findTournamentGrade(
	db: Database,
	competitionId: string,
	seasonId: string,
	source: 'tournament_committee' | 'other' = 'tournament_committee'
) {
	return (
		db
			.select()
			.from(tournamentGrade)
			.where(
				and(
					eq(tournamentGrade.competitionId, competitionId),
					eq(tournamentGrade.seasonId, seasonId),
					eq(tournamentGrade.source, source),
					isNull(tournamentGrade.deletedAt)
				)
			)
			.get() ?? null
	);
}

/** The one grade of an international tournament and season. Returns the new row id. */
export function createTournamentGrade(
	db: Database,
	input: { competitionId: string; seasonId: string; score10: number; note?: string | null },
	now: string
): string {
	return db
		.insert(tournamentGrade)
		.values({
			competitionId: input.competitionId,
			seasonId: input.seasonId,
			source: 'tournament_committee',
			score10: input.score10,
			note: input.note ?? null,
			createdAt: now,
			updatedAt: now
		})
		.returning({ id: tournamentGrade.id })
		.get().id;
}

/** The live note of a tournament and season. */
export function findTournamentNote(db: Database, competitionId: string, seasonId: string) {
	return (
		db
			.select()
			.from(tournamentNote)
			.where(
				and(
					eq(tournamentNote.competitionId, competitionId),
					eq(tournamentNote.seasonId, seasonId),
					isNull(tournamentNote.deletedAt)
				)
			)
			.get() ?? null
	);
}

/** Replaces the note of a tournament and season: the old row is kept as deleted. '' clears it. */
export function replaceTournamentNote(
	db: Database,
	input: { competitionId: string; seasonId: string; body: string },
	now: string
): void {
	const existing = findTournamentNote(db, input.competitionId, input.seasonId);
	if (existing) {
		db.update(tournamentNote)
			.set({ deletedAt: now, updatedAt: now })
			.where(eq(tournamentNote.id, existing.id))
			.run();
	}
	if (!input.body) return;
	db.insert(tournamentNote)
		.values({ ...input, createdAt: now, updatedAt: now })
		.run();
}

/** Sets deleted_at on a tournament grade (an undo withdraws what the run wrote). */
export function softDeleteTournamentGrade(db: Database, id: string, now: string): void {
	db.update(tournamentGrade)
		.set({ deletedAt: now, updatedAt: now })
		.where(and(eq(tournamentGrade.id, id), isNull(tournamentGrade.deletedAt)))
		.run();
}
