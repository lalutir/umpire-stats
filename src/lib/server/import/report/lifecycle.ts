// Life of a tournament report run, on the shared pipeline in runs.ts: upload (read the PDF, store
// the original, keep one raw row for the report and one per assignment), preview (the real run,
// rolled back), confirm, discard, undo. Nothing of a report is logged.

import { eq } from 'drizzle-orm';
import type { ImportRowStatus, ImportRunStatus } from '../../../enums';
import type { AppDatabase } from '../../db/client';
import { importRow, importRun } from '../../db/schema';
import { MAX_FILE_BYTES } from '../limits';
import { looksLikePdf } from '../pdf/extract';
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
	type RunRow,
	type UploadedFile
} from '../runs';
import { safeFilename, sha256Hex, storeOriginal } from '../storage';
import { NO_DECISIONS, type Decisions } from '../types';
import { assignmentKey, executeReport } from './execute';
import { parseReport, ReportUploadError } from './parse';
import type { AssignmentOutcome, RawReportRow, ReportInputRow, ReportOutcome } from './types';

const KIND = 'tournament_report';

/** What a closed run shows, kept next to the decisions in import_run.decisions_json. */
export type StoredSummary = Omit<ReportOutcome, 'journals'>;

function inputRows(rows: RowRow[]): ReportInputRow[] {
	return rows.map((row) => ({
		id: row.id,
		rowNo: row.rowNo,
		status: row.status as ImportRowStatus,
		raw: JSON.parse(row.rawJson) as RawReportRow
	}));
}

/** Is there anything for the owner to look at or decide? Otherwise the run is closed at once. */
export function isActionable(outcome: ReportOutcome): boolean {
	return (
		outcome.totals.updated > 0 ||
		outcome.notes.some((note) => note.status === 'kept') ||
		outcome.rows.some((row) => row.imported && !row.matchId && row.choices.length > 0)
	);
}

/**
 * Reads the report and records the run. A file that is not a report throws ReportUploadError before
 * anything is written. When there is nothing to write or to decide (the same report again) the run
 * is applied at once.
 */
export async function createReportRun(
	context: RunContext,
	upload: UploadedFile
): Promise<{ runId: string; closed: boolean }> {
	if (upload.bytes.byteLength === 0) throw new ReportUploadError('no_file');
	if (upload.bytes.byteLength > MAX_FILE_BYTES) throw new ReportUploadError('too_large');
	if (!looksLikePdf(upload.bytes)) throw new ReportUploadError('not_a_pdf');
	const sha256 = sha256Hex(upload.bytes);
	const { assignments, ...report } = await parseReport(upload.bytes);
	const storedPath = storeOriginal(context.attachmentsDir, sha256, upload.bytes);
	const file = {
		name: safeFilename(upload.name, 'toernooirapport.pdf'),
		sha256,
		size: upload.bytes.byteLength,
		storedPath
	};

	const raws: Array<{ raw: RawReportRow; sourceKey: string }> = [
		{ raw: { version: 1, kind: 'report', file, report }, sourceKey: sha256 },
		...assignments.map((assignment) => ({
			raw: { version: 1 as const, kind: 'assignment' as const, assignment },
			sourceKey: assignmentKey(report.event, assignment)
		}))
	];
	const now = context.now().toISOString();
	const runId = context.db.transaction(
		(tx) => {
			const run = tx
				.insert(importRun)
				.values({
					source: 'refassist_pdf',
					format: KIND,
					status: 'previewed',
					filename: file.name,
					fileSha256: sha256,
					startedAt: now,
					rowsTotal: assignments.length,
					createdBy: context.userId,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: importRun.id })
				.get();
			raws.forEach(({ raw, sourceKey }, index) => {
				tx.insert(importRow)
					.values({
						runId: run.id,
						rowNo: index + 1,
						sourceKey,
						rawJson: JSON.stringify(raw),
						status: 'pending',
						createdAt: now,
						updatedAt: now
					})
					.run();
			});
			return run.id;
		},
		{ behavior: 'immediate' }
	);

	const { outcome } = previewReportRun(context.db, runId, NO_DECISIONS, now);
	if (isActionable(outcome)) return { runId, closed: false };
	applyReportRun(context, runId, NO_DECISIONS);
	return { runId, closed: true };
}

/** Runs the import with the given decisions and rolls everything back. Nothing is written. */
export function previewReportRun(
	db: AppDatabase,
	runId: string,
	decisions: Decisions,
	now: string = new Date().toISOString()
): { run: RunRow; outcome: ReportOutcome } {
	const run = loadRun(db, runId, KIND);
	if (run.status !== 'previewed') {
		throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
	}
	const outcome = previewInRollback(db, (tx) =>
		executeReport(tx, { rows: inputRows(loadRows(tx, runId)), decisions, now, userId: null })
	);
	return { run, outcome };
}

/** Applies a previewed run in one transaction. Throws RunStateError when it was already closed. */
export function applyReportRun(
	context: RunContext,
	runId: string,
	decisions: Decisions
): ReportOutcome {
	const at = context.now();
	const now = at.toISOString();
	return context.db.transaction(
		(tx) => {
			const run = loadRun(tx, runId, KIND);
			if (run.status !== 'previewed') {
				throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
			}
			const stored = loadRows(tx, runId);
			const outcome = executeReport(tx, {
				rows: inputRows(stored),
				decisions,
				now,
				userId: context.userId
			});

			const reported = new Map<string, AssignmentOutcome>(
				outcome.rows.map((row) => [row.rowId, row])
			);
			for (const row of stored) {
				const assignment = reported.get(row.id);
				const ops = outcome.journals.get(row.id) ?? [];
				// The report's own row holds what the run wrote besides the assignments' matches.
				const status: ImportRowStatus =
					assignment?.status ?? (ops.length > 0 ? 'updated' : 'duplicate');
				tx.update(importRow)
					.set({
						status,
						matchId: assignment?.matchId ?? null,
						resultJson: JSON.stringify({ reason: assignment?.reason ?? null, ops }),
						updatedAt: now
					})
					.where(eq(importRow.id, row.id))
					.run();
			}

			const count = (status: ImportRowStatus) =>
				outcome.rows.filter((row) => row.status === status).length;
			const { journals, ...summary } = outcome;
			void journals;
			markRunApplied(tx, {
				run,
				at,
				userId: context.userId,
				ipHash: context.ipHash,
				counts: {
					created: 0,
					updated: count('updated'),
					skipped: count('skipped') + count('duplicate'),
					failed: 0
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

export function discardReportRun(context: RunContext, runId: string): void {
	discardRun(context, runId, KIND);
}

/** Puts back what the run filled in and wrote. See undoRun. */
export function undoReportRun(context: RunContext, runId: string): void {
	undoRun(context, runId, KIND);
}

export function getReportRun(db: AppDatabase, runId: string) {
	return getRun(db, runId, KIND);
}

export function listReportRuns(db: AppDatabase, limit = 20): RunRow[] {
	return listRuns(db, limit, KIND);
}

/** What a closed run reported; null for a run still open or discarded. */
export function storedReportSummary(run: RunRow): StoredSummary | null {
	if (!run.decisionsJson) return null;
	return (JSON.parse(run.decisionsJson) as { summary?: StoredSummary }).summary ?? null;
}
