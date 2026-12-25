// The one suggestion step of both importers and the backfill page: read the facts of the matches,
// propose tournaments, and write exactly what was decided. A match without a decision is left
// alone. Everything runs inside the caller's transaction.

import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { CompetitionScope, Discipline, RevisionReason } from '../../enums';
import { updateMatch } from '../db/matches';
import { latestRevision, type DbTransaction } from '../db/revisions';
import { competition, match, season, tournament, venue } from '../db/schema';
import { listTournaments } from '../db/tournaments';
import { ensureDay } from '../db/tournament-link';
import {
	InvalidDecisionError,
	type Decisions,
	type EventSuggestion,
	type Op
} from '../import/types';
import { suggestTournaments, type Fact, type Proposal } from './suggest';

export interface EventInput {
	/** The match reference of the decision field event.<ref>. */
	ref: string;
	matchId: string;
	classText?: string | null;
	officials?: readonly string[];
	card?: Fact['card'];
}

/** The live, unlinked matches among the inputs, with what the suggester reads of them. */
function facts(tx: DbTransaction, inputs: readonly EventInput[]): Fact[] {
	const wanted = new Map(inputs.map((input) => [input.matchId, input]));
	if (wanted.size === 0) return [];
	return tx
		.select({ row: match, season: season.label, venue: venue.name, competition })
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.leftJoin(venue, eq(venue.id, match.venueId))
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.where(inArray(match.id, [...wanted.keys()]))
		.all()
		.filter(({ row }) => row.deletedAt === null && row.tournamentId === null)
		.map((found) => {
			const { row } = found;
			const input = wanted.get(row.id)!;
			return {
				matchId: row.id,
				seasonId: row.seasonId,
				seasonLabel: found.season,
				date: row.matchDate,
				venueId: row.venueId,
				venueName: found.venue,
				discipline: row.discipline as Discipline | null,
				scope: (found.competition?.scope ?? row.scope) as CompetitionScope,
				card: input.card ?? null,
				classText: input.classText ?? row.classLabel,
				officials: input.officials ?? [],
				international:
					found.competition?.scope === 'international'
						? { competitionId: found.competition.id, name: found.competition.name }
						: null
			};
		});
}

export interface EventResult {
	suggestions: EventSuggestion[];
	/** What was written, by match id, for the journal of an import run. */
	ops: Map<string, Op[]>;
}

export function applyEvents(
	tx: DbTransaction,
	inputs: readonly EventInput[],
	decisions: Decisions,
	context: { now: string; userId: string | null; reason: RevisionReason }
): EventResult {
	const existing = listTournaments(tx).map((row) => ({
		...row,
		dates: row.days.map((day) => day.date)
	}));
	const proposals = suggestTournaments(facts(tx, inputs), existing);
	const refs = new Map(inputs.map((input) => [input.matchId, input.ref]));
	const result: EventResult = { suggestions: [], ops: new Map() };
	const created = new Map<string, string>();
	const write = {
		now: () => context.now,
		changedBy: context.userId,
		reason: context.reason
	};

	for (const proposal of proposals) {
		const choices = existing
			.filter((row) => row.seasonId === proposal.seasonId)
			.map(({ id, name }) => ({ id, name }));
		for (const item of proposal.matches) {
			const ref = refs.get(item.matchId)!;
			const decision = decisions.events?.[ref];
			const proposed = item.strong ? (proposal.existingId ?? 'new') : 'none';
			result.suggestions.push({
				ref,
				matchId: item.matchId,
				proposalRef: proposal.ref,
				name: decisions.eventNames?.[proposal.ref] ?? proposal.name,
				signals: item.signals,
				date: item.date,
				value: decision ?? proposed,
				choices
			});
			if (decision === undefined || decision === 'none') continue;

			const ops: Op[] = [];
			let tournamentId = decision;
			if (decision === 'new') {
				const made = created.get(proposal.ref);
				tournamentId = made ?? createProposed(tx, proposal, decisions, context.now, ops);
				created.set(proposal.ref, tournamentId);
			} else if (!choices.some((choice) => choice.id === decision)) {
				throw new InvalidDecisionError(`Not a tournament for match ${ref}`);
			}
			let tournamentDayId: string | null = null;
			if (item.date) {
				const day = ensureDay(tx, tournamentId, item.date, context.now);
				if (day.created) ops.push({ op: 'day_created', id: day.id, tournamentId });
				tournamentDayId = day.id;
			}
			updateMatch(tx, item.matchId, { tournamentId, tournamentDayId }, write);
			ops.push({
				op: 'match_filled',
				matchId: item.matchId,
				before: { tournamentId: null, tournamentDayId: null },
				after: { tournamentId, tournamentDayId }
			});
			result.ops.set(item.matchId, ops);
		}
	}
	return result;
}

function createProposed(
	tx: DbTransaction,
	proposal: Proposal,
	decisions: Decisions,
	now: string,
	ops: Op[]
): string {
	// One live tournament per international competition: a second one goes without the link.
	const taken =
		proposal.competitionId !== null &&
		!!tx
			.select({ id: tournament.id })
			.from(tournament)
			.where(
				and(eq(tournament.competitionId, proposal.competitionId), isNull(tournament.deletedAt))
			)
			.get();
	const values = {
		name: decisions.eventNames?.[proposal.ref] ?? proposal.name,
		seasonId: proposal.seasonId,
		discipline: proposal.discipline,
		scope: proposal.scope,
		venueId: proposal.venueId,
		competitionId: taken ? null : proposal.competitionId
	};
	const { id } = tx
		.insert(tournament)
		.values({ ...values, createdAt: now, updatedAt: now })
		.returning({ id: tournament.id })
		.get();
	ops.push({ op: 'tournament_created', id, values });
	return id;
}

/**
 * Adds the links of an import run to its journal, on the row that stands for each match. Every
 * linked match ends with where its revisions stand now.
 */
export function journalLinks(
	tx: DbTransaction,
	journals: Map<string, Op[]>,
	linked: EventResult['ops'],
	rowOf: (matchId: string) => string
): void {
	for (const [matchId, ops] of linked) {
		const rowId = rowOf(matchId);
		journals.set(rowId, [
			...(journals.get(rowId) ?? []),
			...ops,
			{ op: 'revision_mark', matchId, revisionNo: latestRevision(tx, matchId) }
		]);
	}
}
