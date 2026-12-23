// Moves the cup and championship matches of earlier PDF imports, which made one competition per
// round, to one competition per season with the round on the match. Only on the owner's request,
// with the names and rounds the owner saw and approved; never from a migration or at start-up. Each
// match gets a revision, the old competition is archived, nothing is deleted (ADR 0009).

import { and, asc, eq, isNull } from 'drizzle-orm';
import { normalizeName } from '../../names';
import { AUDIT_ACTIONS } from '../auth/audit';
import { findOrCreateCompetition } from '../import/entities';
import { PHASE, splitCompetition } from '../import/competition-split';
import type { AppDatabase } from './client';
import { repointMatch } from './matches';
import type { Database } from './revisions';
import { competition, match, season } from './schema';
import { auditChange, change, ManageError, type ManageContext } from './seasons';

export interface CupSplitGroup {
	competitionId: string;
	name: string;
	season: string;
	/** Matches that would move, deleted ones included. */
	count: number;
	/** Null when the name alone does not say how to split it: the owner fills it in. */
	suggestion: { competition: string; round: string } | null;
}

export interface CupSplitMove {
	competitionId: string;
	name: string;
	round: string;
	/** The number of matches the owner saw. */
	expected: number;
}

function matchesOf(db: Database, competitionId: string) {
	return db
		.select({ id: match.id, round: match.round, source: match.source })
		.from(match)
		.where(eq(match.competitionId, competitionId))
		.all();
}

/** The competitions of PDF matches whose name holds a round or another part of a tournament. */
export function listCupSplitGroups(db: AppDatabase): CupSplitGroup[] {
	const competitions = db
		.select({ competition, season: season.label })
		.from(competition)
		.innerJoin(season, eq(season.id, competition.seasonId))
		.where(isNull(competition.deletedAt))
		.orderBy(asc(season.label), asc(competition.name))
		.all();
	return competitions.flatMap(({ competition: row, season: label }) => {
		if (row.scope === 'international') return [];
		const split = splitCompetition(row.name, null);
		const suggestion = split.round ? { competition: split.competition, round: split.round } : null;
		if (!suggestion && !PHASE.test(row.name)) return [];
		const matches = matchesOf(db, row.id);
		if (!matches.some((found) => found.source === 'refassist_pdf')) return [];
		// Without a suggestion, a name whose matches all have a round is done.
		if (!suggestion && matches.every((found) => found.round !== null)) return [];
		return [
			{ competitionId: row.id, name: row.name, season: label, count: matches.length, suggestion }
		];
	});
}

/** Applies all moves in one transaction and returns how many matches changed. */
export function applyCupSplit(context: ManageContext, moves: CupSplitMove[]): number {
	return change(context, (tx, at) => {
		const now = at.toISOString();
		let changed = 0;
		for (const move of moves) {
			const source = tx
				.select()
				.from(competition)
				.where(and(eq(competition.id, move.competitionId), isNull(competition.deletedAt)))
				.get();
			if (!source?.seasonId || source.scope === 'international') {
				throw new ManageError('_form', 'count_changed');
			}
			const matches = matchesOf(tx, source.id);
			if (matches.length !== move.expected) throw new ManageError('_form', 'count_changed');

			const target =
				normalizeName(move.name) === normalizeName(source.name)
					? source.id
					: findOrCreateCompetition(
							tx,
							move.name,
							source.seasonId,
							now,
							source.scope as 'national' | 'district' | 'other'
						);
			let count = 0;
			for (const found of matches) {
				const moved = repointMatch(
					tx,
					found.id,
					{ competitionId: target, ...(found.round === null ? { round: move.round } : {}) },
					{ now: () => now, changedBy: context.userId }
				);
				if (moved) count += 1;
			}
			if (target !== source.id && source.archivedAt === null) {
				const live = tx
					.select({ id: match.id })
					.from(match)
					.where(and(eq(match.competitionId, source.id), isNull(match.deletedAt)))
					.get();
				if (!live) {
					tx.update(competition)
						.set({ archivedAt: now, updatedAt: now })
						.where(eq(competition.id, source.id))
						.run();
				}
			}
			auditChange(tx, context, at, AUDIT_ACTIONS.matchCompetitionSplit, 'competition', source.id, {
				count
			});
			changed += count;
		}
		return changed;
	});
}
