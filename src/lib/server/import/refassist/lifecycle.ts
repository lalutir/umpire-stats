// Life of a RefAssist import run, on the shared pipeline in runs.ts: upload (check and read the
// page, keep one raw row per card), preview (the real import, rolled back), confirm, discard, undo.
// The uploaded page is never stored: it holds a token and account ids. A row holds the extracted
// card fields only, and nothing of a card is logged.

import { eq } from 'drizzle-orm';
import type { ImportRowStatus, ImportRunStatus } from '../../../enums';
import type { AppDatabase } from '../../db/client';
import { importRow, importRun } from '../../db/schema';
import { MAX_REFASSIST_BYTES } from '../limits';
import {
	discardRun,
	getRun,
	listRuns,
	loadRows,
	loadRun,
	markRunApplied,
	previewInRollback,
	RunStateError,
	undoRun,
	type RowRow,
	type RunContext,
	type RunRow
} from '../runs';
import { safeFilename } from '../storage';
import { NO_DECISIONS, type Decisions, type Op } from '../types';
import { executeRefassist } from './execute';
import { parseRefassist, RefassistUploadError } from './parse';
import type {
	RawRefassistRow,
	RefassistInputRow,
	RefassistOutcome,
	RefassistRowOutcome
} from './types';

export interface RefassistUpload {
	name: string;
	bytes: Uint8Array;
}

/** What a closed run keeps next to its rows, in import_run.decisions_json. */
export type StoredSummary = Omit<RefassistOutcome, 'rows' | 'journals'>;

type StoredRowResult = Omit<RefassistRowOutcome, 'rowId' | 'rowNo' | 'status' | 'matchId'> & {
	ops: Op[];
};

function parseRaw(row: RowRow): RawRefassistRow {
	return JSON.parse(row.rawJson) as RawRefassistRow;
}

function inputRows(rows: RowRow[]): RefassistInputRow[] {
	return rows.map((row) => ({
		id: row.id,
		rowNo: row.rowNo,
		status: row.status as ImportRowStatus,
		raw: parseRaw(row)
	}));
}

/** Is there anything for the owner to look at or decide? Otherwise the run is closed at once. */
export function isActionable(outcome: RefassistOutcome): boolean {
	const { totals } = outcome;
	return (
		totals.created + totals.updated + totals.needsDecision + totals.different > 0 ||
		outcome.rows.some((row) => row.includable && !row.applied) ||
		outcome.missing.length > 0
	);
}

/**
 * Checks and reads the page and records the run with one raw row per card. A refused file (not an
 * .htm page, too big, no cards) throws RefassistUploadError before anything is written. When there
 * is nothing to write or to decide (the same page again) the run is applied at once.
 */
export function createRefassistRun(
	context: RunContext,
	upload: RefassistUpload
): { runId: string; closed: boolean } {
	if (upload.bytes.byteLength === 0) throw new RefassistUploadError('no_file');
	if (!/\.html?$/i.test(upload.name.trim())) throw new RefassistUploadError('not_html');
	if (upload.bytes.byteLength > MAX_REFASSIST_BYTES) throw new RefassistUploadError('too_large');
	const html = new TextDecoder().decode(upload.bytes);
	if (!html.trimStart().startsWith('<')) throw new RefassistUploadError('not_html');
	const cards = parseRefassist(html);

	const now = context.now().toISOString();
	const runId = context.db.transaction(
		(tx) => {
			const run = tx
				.insert(importRun)
				.values({
					source: 'refassist',
					status: 'previewed',
					filename: safeFilename(upload.name, 'aanwijzingen.htm'),
					startedAt: now,
					rowsTotal: cards.filter((card) => card.kind !== 'tournament').length,
					createdBy: context.userId,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: importRun.id })
				.get();
			cards.forEach((card, index) => {
				const raw: RawRefassistRow = { version: 1, ...card };
				tx.insert(importRow)
					.values({
						runId: run.id,
						rowNo: index + 1,
						sourceKey: card.kind === 'tournament' ? null : card.matchId,
						rawJson: JSON.stringify(raw),
						// A tournament card is kept and never imported.
						status:
							card.kind === 'match' ? 'pending' : card.kind === 'failed' ? 'failed' : 'skipped',
						error: card.kind === 'failed' ? card.code : null,
						createdAt: now,
						updatedAt: now
					})
					.run();
			});
			return run.id;
		},
		{ behavior: 'immediate' }
	);

	const { outcome } = previewRefassistRun(context.db, runId, NO_DECISIONS, now);
	if (isActionable(outcome)) return { runId, closed: false };
	applyRefassistRun(context, runId, NO_DECISIONS);
	return { runId, closed: true };
}

/** Runs the import with the given decisions and rolls everything back. Nothing is written. */
export function previewRefassistRun(
	db: AppDatabase,
	runId: string,
	decisions: Decisions,
	now: string = new Date().toISOString()
): { run: RunRow; outcome: RefassistOutcome } {
	const run = loadRun(db, runId, 'refassist');
	if (run.status !== 'previewed') {
		throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
	}
	const outcome = previewInRollback(db, (tx) =>
		executeRefassist(tx, { rows: inputRows(loadRows(tx, runId)), decisions, now, userId: null })
	);
	return { run, outcome };
}

/** Applies a previewed run in one transaction. Throws RunStateError when it was already closed. */
export function applyRefassistRun(
	context: RunContext,
	runId: string,
	decisions: Decisions
): RefassistOutcome {
	const at = context.now();
	const now = at.toISOString();
	return context.db.transaction(
		(tx) => {
			const run = loadRun(tx, runId, 'refassist');
			if (run.status !== 'previewed') {
				throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
			}
			const outcome = executeRefassist(tx, {
				rows: inputRows(loadRows(tx, runId)),
				decisions,
				now,
				userId: context.userId
			});

			const reported = new Map(outcome.rows.map((row) => [row.rowId, row]));
			for (const stored of loadRows(tx, runId)) {
				const row = reported.get(stored.id);
				const ops = outcome.journals.get(stored.id) ?? [];
				let result: StoredRowResult | { ops: Op[] } = { ops };
				if (row) {
					const { rowId, rowNo, status, matchId, ...rest } = row;
					void rowId;
					void rowNo;
					void status;
					void matchId;
					result = { ...rest, ops };
				}
				tx.update(importRow)
					.set({
						...(row
							? {
									status: row.status,
									matchId: row.matchId,
									error: row.status === 'failed' ? (row.reason ?? 'failed') : null
								}
							: {}),
						resultJson: JSON.stringify(result),
						updatedAt: now
					})
					.where(eq(importRow.id, stored.id))
					.run();
			}

			const count = (status: ImportRowStatus) =>
				outcome.rows.filter((row) => row.status === status).length;
			const { rows, journals, ...summary } = outcome;
			void rows;
			void journals;
			markRunApplied(tx, {
				run,
				at,
				userId: context.userId,
				ipHash: context.ipHash,
				counts: {
					created: count('created'),
					updated: count('updated'),
					skipped: count('skipped'),
					failed: count('failed')
				},
				// The summary rides along with the owner's decisions: both are what the run decided.
				decisions: { ...decisions, summary } as Decisions,
				auditCount: outcome.rows.length
			});
			return outcome;
		},
		{ behavior: 'immediate' }
	);
}

export function discardRefassistRun(context: RunContext, runId: string): void {
	discardRun(context, runId, 'refassist');
}

/** Soft deletes what the run created and puts back what it changed. See undoRun. */
export function undoRefassistRun(context: RunContext, runId: string): { matchesHidden: number } {
	return undoRun(context, runId, 'refassist');
}

export function getRefassistRun(db: AppDatabase, runId: string) {
	return getRun(db, runId, 'refassist');
}

export function listRefassistRuns(db: AppDatabase, limit = 20): RunRow[] {
	return listRuns(db, limit, 'refassist');
}

/** The match and failed cards of a closed run, as they were reported when it was applied. */
export function storedRefassistRows(rows: RowRow[]): RefassistRowOutcome[] {
	return rows.flatMap((row) => {
		const raw = parseRaw(row);
		if (raw.kind === 'tournament') return [];
		const stored = row.resultJson ? (JSON.parse(row.resultJson) as Partial<StoredRowResult>) : {};
		const { ops, ...rest } = stored;
		void ops;
		return [
			{
				ref: null,
				reason: raw.kind === 'failed' ? raw.code : null,
				target: null,
				date: raw.date,
				time: raw.kind === 'match' ? raw.time : null,
				home: raw.home,
				away: raw.away,
				partner: raw.kind === 'match' ? (raw.colleagues[0] ?? null) : null,
				role: raw.kind === 'match' ? raw.roleText : null,
				competition: null,
				round: null,
				matchStatus: null,
				flags: [],
				diffs: [],
				includable: false,
				applied: false,
				links: [],
				chosenLink: null,
				...rest,
				rowId: row.id,
				rowNo: row.rowNo,
				status: row.status as ImportRowStatus,
				matchId: row.matchId
			}
		];
	});
}

/** What a closed run reported besides its rows; null for a run still open or discarded. */
export function storedRefassistSummary(run: RunRow): StoredSummary | null {
	if (!run.decisionsJson) return null;
	return (JSON.parse(run.decisionsJson) as { summary?: StoredSummary }).summary ?? null;
}
