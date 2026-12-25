// Merging a duplicate team or venue (the source) into the one that stays (the target). In one
// transaction: every match that refers to the source, deleted ones included, is pointed at the
// target with its own revision; the source's name and aliases become aliases of the target, so an
// import of the old spelling finds it; empty fields of the target are filled; and the source gets
// deleted_at and merged_into_id. Nothing is deleted, and there is no automatic undo.

import { and, eq, isNull, or } from 'drizzle-orm';
import { normalizeName } from '../../names';
import { AUDIT_ACTIONS } from '../auth/audit';
import { createTeamAlias, createVenueAlias, softDeleteAlias } from '../import/entities';
import type { AppDatabase } from './client';
import { repointMatch } from './matches';
import type { Database, DbTransaction } from './revisions';
import { match, team, teamAlias, tournament, venue, venueAlias } from './schema';
import { auditChange, change, ManageError, type ManageContext } from './seasons';

export type MergeKind = 'team' | 'venue';

export interface MergeItem {
	id: string;
	name: string;
	aliases: string[];
	/** Matches that refer to it, deleted ones included. */
	matches: number;
}

export interface MergePreview {
	source: { id: string; name: string };
	target: { id: string; name: string };
	/** Matches that will be changed, deleted ones included. */
	count: number;
}

const liveAliases = (db: Database, kind: MergeKind) =>
	kind === 'team'
		? db
				.select({ id: teamAlias.id, ownerId: teamAlias.teamId, alias: teamAlias.alias })
				.from(teamAlias)
				.where(isNull(teamAlias.deletedAt))
				.all()
		: db
				.select({ id: venueAlias.id, ownerId: venueAlias.venueId, alias: venueAlias.alias })
				.from(venueAlias)
				.where(isNull(venueAlias.deletedAt))
				.all();

/** The live teams or venues, by name. */
export function listMergeItems(db: AppDatabase, kind: MergeKind): MergeItem[] {
	const table = kind === 'team' ? team : venue;
	const uses = new Map<string, number>();
	for (const row of db
		.select({ home: match.homeTeamId, away: match.awayTeamId, venue: match.venueId })
		.from(match)
		.all()) {
		for (const id of kind === 'team' ? [row.home, row.away] : [row.venue]) {
			if (id) uses.set(id, (uses.get(id) ?? 0) + 1);
		}
	}
	const aliases = liveAliases(db, kind);
	return db
		.select({ id: table.id, name: table.name })
		.from(table)
		.where(isNull(table.deletedAt))
		.all()
		.map((row) => ({
			...row,
			aliases: aliases.filter((alias) => alias.ownerId === row.id).map((alias) => alias.alias),
			matches: uses.get(row.id) ?? 0
		}))
		.sort((a, b) => a.name.localeCompare(b.name, 'nl') || a.id.localeCompare(b.id));
}

function liveRecord(db: Database, kind: MergeKind, id: string, field: string) {
	const table = kind === 'team' ? team : venue;
	const row = db
		.select()
		.from(table)
		.where(and(eq(table.id, id), isNull(table.deletedAt)))
		.get();
	if (!row) throw new ManageError(field, 'not_found');
	return row;
}

function referring(db: Database, kind: MergeKind, id: string) {
	return db
		.select()
		.from(match)
		.where(
			kind === 'team'
				? or(eq(match.homeTeamId, id), eq(match.awayTeamId, id))
				: eq(match.venueId, id)
		)
		.all();
}

/** The checks of a merge and what it would change. Throws ManageError when it may not happen. */
function plan(db: Database, kind: MergeKind, sourceId: string, targetId: string) {
	if (sourceId === targetId) throw new ManageError('target', 'same');
	const source = liveRecord(db, kind, sourceId, 'source');
	const target = liveRecord(db, kind, targetId, 'target');
	const matches = referring(db, kind, sourceId);
	const moved = (id: string | null) => (id === sourceId ? targetId : id);
	if (kind === 'team' && matches.some((row) => moved(row.homeTeamId) === moved(row.awayTeamId))) {
		throw new ManageError('target', 'home_away');
	}
	return { source, target, matches, moved };
}

export function previewMerge(
	db: AppDatabase,
	kind: MergeKind,
	sourceId: string,
	targetId: string
): MergePreview {
	const { source, target, matches } = plan(db, kind, sourceId, targetId);
	return {
		source: { id: source.id, name: source.name },
		target: { id: target.id, name: target.name },
		count: matches.length
	};
}

/** The source's name and aliases become the target's, unless the target already answers to them. */
function moveAliases(
	tx: DbTransaction,
	kind: MergeKind,
	source: { id: string; name: string },
	target: { id: string; name: string },
	now: string
): void {
	const aliases = liveAliases(tx, kind);
	const old = aliases.filter((row) => row.ownerId === source.id);
	const known = new Set(
		[
			target.name,
			...aliases.filter((row) => row.ownerId === target.id).map((row) => row.alias)
		].map(normalizeName)
	);
	for (const alias of [source.name, ...old.map((row) => row.alias)]) {
		const key = normalizeName(alias);
		if (known.has(key)) continue;
		known.add(key);
		if (kind === 'team') createTeamAlias(tx, target.id, alias, now);
		else createVenueAlias(tx, target.id, alias, now);
	}
	for (const row of old) {
		softDeleteAlias(tx, kind === 'team' ? 'team_alias' : 'venue_alias', row.id, now);
	}
}

/** The empty columns of the target that the source has a value for. */
function emptyFilled<T extends object>(source: T, target: T, keys: (keyof T)[]): Partial<T> {
	return Object.fromEntries(
		keys
			.filter((key) => target[key] === null && source[key] !== null)
			.map((key) => [key, source[key]])
	) as Partial<T>;
}

function retire(
	tx: DbTransaction,
	kind: MergeKind,
	sourceId: string,
	targetId: string,
	now: string
) {
	const table = kind === 'team' ? team : venue;
	tx.update(table)
		.set({ deletedAt: now, updatedAt: now, mergedIntoId: targetId })
		.where(eq(table.id, sourceId))
		.run();
}

function fillTarget(
	tx: DbTransaction,
	kind: MergeKind,
	sourceId: string,
	targetId: string,
	now: string
): void {
	if (kind === 'team') {
		const read = (id: string) => tx.select().from(team).where(eq(team.id, id)).get()!;
		const values = emptyFilled(read(sourceId), read(targetId), [
			'clubName',
			'teamCode',
			'country',
			'externalRef'
		]);
		if (Object.keys(values).length === 0) return;
		tx.update(team)
			.set({ ...values, updatedAt: now })
			.where(eq(team.id, targetId))
			.run();
	} else {
		const read = (id: string) => tx.select().from(venue).where(eq(venue.id, id)).get()!;
		const values = emptyFilled(read(sourceId), read(targetId), [
			'city',
			'country',
			'distanceKmFromHome',
			'externalRef'
		]);
		if (Object.keys(values).length === 0) return;
		tx.update(venue)
			.set({ ...values, updatedAt: now })
			.where(eq(venue.id, targetId))
			.run();
	}
}

/**
 * Merges the source into the target. `expectedCount` is the number of matches the owner confirmed:
 * when it no longer holds, nothing happens. Returns the number of matches changed.
 */
export function mergeRecords(
	context: ManageContext,
	kind: MergeKind,
	sourceId: string,
	targetId: string,
	expectedCount: number
): number {
	return change(context, (tx, at) => {
		const { source, target, matches, moved } = plan(tx, kind, sourceId, targetId);
		if (matches.length !== expectedCount) throw new ManageError('_form', 'count_changed');
		const now = at.toISOString();
		for (const row of matches) {
			repointMatch(
				tx,
				row.id,
				kind === 'team'
					? { homeTeamId: moved(row.homeTeamId), awayTeamId: moved(row.awayTeamId) }
					: { venueId: targetId },
				{ now: () => now, changedBy: context.userId }
			);
		}
		if (kind === 'venue') {
			// deleted tournaments too, so none keeps pointing at a merged-away venue
			tx.update(tournament)
				.set({ venueId: targetId, updatedAt: now })
				.where(eq(tournament.venueId, sourceId))
				.run();
		}
		moveAliases(tx, kind, source, target, now);
		fillTarget(tx, kind, sourceId, targetId, now);
		retire(tx, kind, sourceId, targetId, now);
		const action = kind === 'team' ? AUDIT_ACTIONS.teamMerge : AUDIT_ACTIONS.venueMerge;
		auditChange(tx, context, at, action, kind, sourceId, { count: matches.length });
		return matches.length;
	});
}
