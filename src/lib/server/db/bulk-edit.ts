// Bulk edit: set the discipline and/or the competition of many matches in one go. It exists for the
// matches the Excel import creates, which carry neither (the sheet does not say outdoor or indoor,
// nor which class). The whole request is one transaction: when one id is unknown or deleted, nothing
// changes. Every match that changes gets an ordinary 'edit' revision through updateMatch, and the
// action is one audit row. Nothing is deleted.

import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import {
	DISCIPLINES,
	MATCH_SCOPES,
	MATCH_SOURCES,
	type Discipline,
	type MatchScope,
	type MatchSource
} from '../../enums';
import { cleanName } from '../../names';
import { isUuidV7 } from '../../uuid';
import { AUDIT_ACTIONS, writeAudit } from '../auth/audit';
import { findOrCreateCompetition } from '../import/entities';
import type { AppDatabase } from './client';
import { updateMatch, type MatchPatch } from './matches';
import { competition, match, person, season, team } from './schema';

export const BULK_PAGE_SIZE = 50;
export const MAX_BULK_IDS = 200;
export const MAX_COMPETITION_NAME = 120;

export type BulkEditCode =
	| 'no_selection'
	| 'too_many'
	| 'bad_id'
	| 'unknown_ids'
	| 'no_change'
	| 'bad_discipline'
	| 'bad_competition';

/** The request is refused and nothing was changed. The code is translated in the route. */
export class BulkEditError extends Error {
	constructor(
		readonly code: BulkEditCode,
		readonly detail: number | null = null
	) {
		super(detail === null ? code : `${code}: ${detail}`);
		this.name = 'BulkEditError';
	}
}

// --- The list ------------------------------------------------------------------------------------

export interface BulkFilter {
	seasonId?: string;
	scope?: MatchScope;
	source?: MatchSource;
	/** Only matches without a discipline. */
	disciplineEmpty?: boolean;
}

export interface BulkMatch {
	id: string;
	seasonLabel: string;
	scope: MatchScope;
	seq: number | null;
	source: MatchSource;
	discipline: Discipline | null;
	competition: string | null;
	classLabel: string | null;
	partner: string | null;
	matchDate: string | null;
	home: string | null;
	away: string | null;
	homeCountry: string | null;
	awayCountry: string | null;
}

export interface BulkPage {
	items: BulkMatch[];
	total: number;
	/** 1-based, clamped to the pages there are. */
	page: number;
	pages: number;
}

export function listSeasonOptions(db: AppDatabase): Array<{ id: string; label: string }> {
	return db
		.select({ id: season.id, label: season.label })
		.from(season)
		.where(isNull(season.deletedAt))
		.orderBy(desc(season.label))
		.all();
}

function filterWhere(filter: BulkFilter) {
	return and(
		isNull(match.deletedAt),
		filter.seasonId ? eq(match.seasonId, filter.seasonId) : undefined,
		filter.scope ? eq(match.scope, filter.scope) : undefined,
		filter.source ? eq(match.source, filter.source) : undefined,
		filter.disciplineEmpty ? isNull(match.discipline) : undefined
	);
}

/** One page of live matches, newest season first. Unknown filter values are the caller's to drop. */
export function listBulkMatches(db: AppDatabase, filter: BulkFilter, requestedPage = 1): BulkPage {
	const total = db.select({ n: count() }).from(match).where(filterWhere(filter)).get()?.n ?? 0;
	const pages = Math.max(1, Math.ceil(total / BULK_PAGE_SIZE));
	const page = Math.min(Math.max(1, Math.trunc(requestedPage) || 1), pages);
	const home = alias(team, 'bulk_home_team');
	const away = alias(team, 'bulk_away_team');
	const rows = db
		.select({
			match,
			seasonLabel: season.label,
			competition: competition.name,
			partner: person.displayName,
			home: home.name,
			away: away.name
		})
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.leftJoin(person, eq(person.id, match.partnerId))
		.leftJoin(home, eq(home.id, match.homeTeamId))
		.leftJoin(away, eq(away.id, match.awayTeamId))
		.where(filterWhere(filter))
		.orderBy(
			desc(season.label),
			asc(match.scope),
			asc(match.seqInSeason),
			asc(match.createdAt),
			asc(match.id)
		)
		.limit(BULK_PAGE_SIZE)
		.offset((page - 1) * BULK_PAGE_SIZE)
		.all();
	return {
		total,
		page,
		pages,
		items: rows.map((row) => ({
			id: row.match.id,
			seasonLabel: row.seasonLabel,
			scope: row.match.scope as MatchScope,
			seq: row.match.seqInSeason,
			source: row.match.source as MatchSource,
			discipline: row.match.discipline as Discipline | null,
			competition: row.competition,
			classLabel: row.match.classLabel,
			partner: row.partner,
			matchDate: row.match.matchDate,
			home: row.home,
			away: row.away,
			homeCountry: row.match.homeCountry,
			awayCountry: row.match.awayCountry
		}))
	};
}

/** The filter values a request may carry; anything else is dropped (a stale or hand-made URL). */
export function filterFrom(values: {
	seasonId?: string | null;
	scope?: string | null;
	source?: string | null;
	disciplineEmpty?: string | null;
}): BulkFilter {
	const filter: BulkFilter = {};
	if (values.seasonId && isUuidV7(values.seasonId)) filter.seasonId = values.seasonId;
	if (values.scope && (MATCH_SCOPES as readonly string[]).includes(values.scope)) {
		filter.scope = values.scope as MatchScope;
	}
	if (values.source && (MATCH_SOURCES as readonly string[]).includes(values.source)) {
		filter.source = values.source as MatchSource;
	}
	if (values.disciplineEmpty === '1') filter.disciplineEmpty = true;
	return filter;
}

// --- The edit ------------------------------------------------------------------------------------

export interface BulkEditInput {
	ids: string[];
	/** Undefined leaves the discipline as it is. */
	discipline?: Discipline;
	/** A competition name; undefined leaves the competition as it is. */
	competition?: string;
}

export interface BulkEditContext {
	now: () => Date;
	userId: string | null;
	ipHash?: string | null;
}

export interface BulkEditResult {
	/** Matches that were selected. */
	selected: number;
	/** Matches that really changed (the others already had these values). */
	changed: number;
}

/**
 * Sets the discipline and/or the competition of the selected matches. A competition that does not
 * exist in the match's season and scope is created; the class label is filled from it only when the
 * match has none. Throws BulkEditError, with nothing changed, for an empty or oversized selection,
 * a bad or unknown id, an unknown discipline, a competition name that is empty or too long, or a
 * request that changes nothing.
 */
export function bulkSetClassification(
	db: AppDatabase,
	context: BulkEditContext,
	input: BulkEditInput
): BulkEditResult {
	const ids = [...new Set(input.ids)];
	if (ids.length === 0) throw new BulkEditError('no_selection');
	if (ids.length > MAX_BULK_IDS) throw new BulkEditError('too_many', MAX_BULK_IDS);
	if (!ids.every(isUuidV7)) throw new BulkEditError('bad_id');
	if (
		input.discipline !== undefined &&
		!(DISCIPLINES as readonly string[]).includes(input.discipline)
	) {
		throw new BulkEditError('bad_discipline');
	}
	const name = input.competition === undefined ? undefined : cleanName(input.competition);
	if (name !== undefined && (name.length === 0 || name.length > MAX_COMPETITION_NAME)) {
		throw new BulkEditError('bad_competition', MAX_COMPETITION_NAME);
	}
	if (input.discipline === undefined && name === undefined) throw new BulkEditError('no_change');

	const at = context.now();
	const now = at.toISOString();
	return db.transaction(
		(tx) => {
			const found = tx
				.select()
				.from(match)
				.where(and(inArray(match.id, ids), isNull(match.deletedAt)))
				.all();
			if (found.length !== ids.length) {
				throw new BulkEditError('unknown_ids', ids.length - found.length);
			}

			let changed = 0;
			for (const row of found) {
				const patch: MatchPatch = {};
				if (input.discipline !== undefined && row.discipline !== input.discipline) {
					patch.discipline = input.discipline;
				}
				if (name !== undefined) {
					// A hand-typed name: found by its normalised name (case, accents, spacing), else created.
					const competitionId = findOrCreateCompetition(
						tx,
						name,
						row.seasonId,
						now,
						row.scope as MatchScope,
						'normalised'
					);
					if (row.competitionId !== competitionId) patch.competitionId = competitionId;
					if (!row.classLabel) patch.classLabel = name;
				}
				if (Object.keys(patch).length === 0) continue;
				updateMatch(tx, row.id, patch, {
					now: () => now,
					changedBy: context.userId,
					reason: 'edit'
				});
				changed += 1;
			}

			if (changed > 0) {
				writeAudit(tx, at, {
					action: AUDIT_ACTIONS.matchBulkEdit,
					userId: context.userId,
					entity: 'match',
					ipHash: context.ipHash ?? null,
					detail: {
						reason:
							input.discipline !== undefined && name !== undefined
								? 'discipline_competition'
								: input.discipline !== undefined
									? 'discipline'
									: 'competition',
						count: changed
					}
				});
			}
			return { selected: ids.length, changed };
		},
		{ behavior: 'immediate' }
	);
}
