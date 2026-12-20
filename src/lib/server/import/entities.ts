// Finding and creating the reference records an import points at: seasons, competitions, venues,
// teams and people, with the aliases that remember which spelling belongs to which record. All
// functions take a connection or a transaction handle. Nothing here deletes; an alias that is
// withdrawn gets deleted_at.

import { and, eq, isNull } from 'drizzle-orm';
import { cleanName, nameSimilarity, normalizeName, splitTeamName } from '../../names';
import type { Database } from '../db/revisions';
import {
	competition,
	person,
	personAlias,
	season,
	team,
	teamAlias,
	venue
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

/**
 * Every live person or team with the spellings that resolve to it. `before` is the state when the
 * index was built (what the owner sees when choosing); `find` also sees what was added since.
 */
export class NameIndex {
	private readonly byKey = new Map<string, NameEntry>();
	readonly before: NameEntry[];

	constructor(entries: NameEntry[]) {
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

	/** Records that existed before the run and look like this name (never the exact match). */
	candidates(name: string): Candidate[] {
		return this.before
			.map((entry) => ({
				id: entry.id,
				displayName: entry.displayName,
				score: Math.max(...entry.keys.map((key) => nameSimilarity(name, key)), 0)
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

/** Sets deleted_at on an alias (an undo withdraws what the run learned). */
export function softDeleteAlias(
	db: Database,
	table: 'person_alias' | 'team_alias',
	id: string,
	now: string
): void {
	if (table === 'person_alias') {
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
 * The national competition with this name (the class without poule) in the season. A national
 * competition can be played outdoor and indoor, so the discipline stays open on the competition.
 */
export function findOrCreateCompetition(
	db: Database,
	name: string,
	seasonId: string,
	now: string
): string {
	const existing = db
		.select({ id: competition.id })
		.from(competition)
		.where(
			and(
				eq(competition.name, name),
				eq(competition.seasonId, seasonId),
				eq(competition.scope, 'national'),
				isNull(competition.deletedAt)
			)
		)
		.get();
	if (existing) return existing.id;
	return db
		.insert(competition)
		.values({ name, scope: 'national', seasonId, createdAt: now, updatedAt: now })
		.returning({ id: competition.id })
		.get().id;
}

/** The venue with this name (compared without case and accents), created when it is new. */
export function findOrCreateVenue(
	db: Database,
	name: string,
	city: string | null,
	now: string
): string {
	const key = normalizeName(name);
	const existing = db
		.select()
		.from(venue)
		.where(isNull(venue.deletedAt))
		.all()
		.find((row) => normalizeName(row.name) === key);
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

