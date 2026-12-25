// Proposals for matches that were imported before tournaments existed, from the raw rows of the
// applied import runs and the international competitions. Nothing is parsed again and nothing is
// written without a decision. This is not an import run: a link is taken back per match through
// its revisions.

import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { AUDIT_ACTIONS, writeAudit } from '../auth/audit';
import type { AppDatabase } from '../db/client';
import { latestRevision, type DbTransaction } from '../db/revisions';
import { competition, importRow, importRun, match, team } from '../db/schema';
import type { ManageContext } from '../db/seasons';
import { normaliseForm } from '../import/pdf/normalise';
import {
	NO_DECISIONS,
	type Decisions,
	type EventSuggestion,
	type RawPdfRow
} from '../import/types';
import type { RawRefassistRow } from '../import/refassist/types';
import { applyEvents, type EventInput } from './apply';
import { cardFor } from './suggest';

export const backfillRef = (matchId: string) =>
	createHash('sha256').update(matchId).digest('hex').slice(0, 12);

/** What the stored rows of applied imports say about each match. */
function inputsOf(tx: DbTransaction): EventInput[] {
	const inputs = new Map<string, EventInput & { officials: string[] }>();
	const inputFor = (matchId: string) => {
		let input = inputs.get(matchId);
		if (!input) {
			input = { ref: backfillRef(matchId), matchId, officials: [] };
			inputs.set(matchId, input);
		}
		return input;
	};

	// Every live, unlinked international match is looked at, imported or not.
	const international = tx
		.select({ id: match.id })
		.from(match)
		.innerJoin(competition, eq(competition.id, match.competitionId))
		.where(
			and(
				eq(competition.scope, 'international'),
				eq(match.scope, 'international'),
				isNull(match.deletedAt)
			)
		)
		.all();
	for (const { id } of international) inputFor(id);

	const rows = tx
		.select({
			runId: importRun.id,
			source: importRun.source,
			matchId: importRow.matchId,
			raw: importRow.rawJson
		})
		.from(importRow)
		.innerJoin(importRun, eq(importRun.id, importRow.runId))
		.where(
			and(
				eq(importRun.status, 'applied'),
				inArray(importRun.source, ['refassist_pdf', 'refassist']),
				isNull(importRun.deletedAt)
			)
		)
		.orderBy(asc(importRun.startedAt), asc(importRow.rowNo))
		.all();
	// The tournament cards of each RefAssist page: a match card only holds their name.
	const cards = rows.flatMap((row) => {
		if (row.source !== 'refassist') return [];
		const raw = JSON.parse(row.raw) as RawRefassistRow;
		return raw.kind === 'tournament' ? [{ runId: row.runId, ...raw }] : [];
	});
	for (const row of rows) {
		if (!row.matchId) continue;
		if (row.source === 'refassist') {
			const raw = JSON.parse(row.raw) as RawRefassistRow;
			if (raw.kind !== 'match') continue;
			const input = inputFor(row.matchId);
			input.classText ??= raw.competitionText;
			if (raw.tournament) {
				const samePage = cards.filter((card) => card.runId === row.runId);
				input.card = cardFor(samePage, raw.tournament, raw.date);
			}
		} else {
			const { parsed } = JSON.parse(row.raw) as RawPdfRow;
			if (!parsed) continue;
			let form: ReturnType<typeof normaliseForm>;
			try {
				form = normaliseForm(parsed);
			} catch (error) {
				if (error instanceof RangeError) continue;
				throw error;
			}
			const input = inputFor(row.matchId);
			input.classText ??= form.match.classLabel;
			input.officials.push(...form.officials);
		}
	}
	return [...inputs.values()];
}

export interface BackfillMatch extends EventSuggestion {
	/** The revision the preview was made on. */
	revision: number;
	home: string | null;
	away: string | null;
}

/** The matches with a proposal, oldest first. Without decisions nothing is written. */
export function previewBackfill(db: AppDatabase, now: string): BackfillMatch[] {
	return db.transaction((tx) => {
		const { suggestions } = applyEvents(tx, inputsOf(tx), NO_DECISIONS, {
			now,
			userId: null,
			reason: 'edit'
		});
		const teams = new Map(
			tx
				.select({ id: team.id, name: team.name })
				.from(team)
				.all()
				.map((row) => [row.id, row.name])
		);
		return suggestions
			.map((suggestion): BackfillMatch => {
				const row = tx.select().from(match).where(eq(match.id, suggestion.matchId)).get()!;
				const international = row.scope === 'international';
				return {
					...suggestion,
					revision: latestRevision(tx, row.id),
					home: (international ? row.homeCountry : teams.get(row.homeTeamId ?? '')) ?? null,
					away: (international ? row.awayCountry : teams.get(row.awayTeamId ?? '')) ?? null
				};
			})
			.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
	});
}

/** A match changed since the preview was shown. */
export class StaleBackfillError extends Error {}

/**
 * Writes the confirmed links in one transaction, one revision per match. `revisions` holds what the
 * preview showed, by match reference: a match that has moved on since is refused, with nothing
 * written. Returns the number of matches linked.
 */
export function applyBackfill(
	context: ManageContext,
	decisions: Decisions,
	revisions: Record<string, number>
): number {
	const at = context.now();
	return context.db.transaction(
		(tx) => {
			const inputs = inputsOf(tx);
			for (const { ref, matchId } of inputs) {
				const decision = decisions.events?.[ref];
				if (!decision || decision === 'none') continue;
				if (revisions[ref] !== latestRevision(tx, matchId)) {
					const linked = tx
						.select({ tournamentId: match.tournamentId })
						.from(match)
						.where(eq(match.id, matchId))
						.get()?.tournamentId;
					// a second post of the same form: already done
					if (!linked) throw new StaleBackfillError(`Match ${matchId} has changed`);
				}
			}
			const { ops } = applyEvents(tx, inputs, decisions, {
				now: at.toISOString(),
				userId: context.userId,
				reason: 'edit'
			});
			if (ops.size > 0) {
				writeAudit(tx, at, {
					action: AUDIT_ACTIONS.tournamentBackfill,
					userId: context.userId,
					ipHash: context.ipHash ?? null,
					entity: 'tournament',
					detail: { count: ops.size }
				});
			}
			return ops.size;
		},
		{ behavior: 'immediate' }
	);
}
