// Life of an Excel import run, on the shared pipeline in runs.ts: upload (read the workbook, keep
// every sheet row raw), preview (the real import, rolled back), confirm (the same import in one
// transaction), discard, undo. Discard and undo are the shared functions with source 'excel'. The
// raw rows, structural ones and the Totaal sheets included, are kept forever like the PDF rows.

import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { ImportRowStatus, ImportRunStatus } from '../../../enums';
import type { AppDatabase } from '../../db/client';
import { importRow, importRun } from '../../db/schema';
import { eq } from 'drizzle-orm';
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
import { MAX_XLSX_BYTES } from '../limits';
import { safeFilename, sha256Hex, storedPathFor, storeOriginal } from '../storage';
import { NO_DECISIONS, type Decisions, type Op } from '../types';
import { ExcelUploadError } from '../xlsx/errors';
import { readWorkbook } from '../xlsx/read';
import { executeExcelImport, type ExcelRunFile } from './execute';
import { extractRows, sourceKeyOf } from './sheet';
import type {
	ExcelInputRow,
	ExcelNameOutcome,
	ExcelOutcome,
	ExcelRowOutcome,
	ExcelTotals,
	RawExcelRow,
	TournamentOutcome
} from './types';

export interface ExcelUpload {
	name: string;
	bytes: Uint8Array;
}

/** What a closed run keeps next to its rows, in import_run.decisions_json. */
export interface StoredSummary {
	names: ExcelNameOutcome[];
	tournaments: TournamentOutcome[];
	warnings: string[];
	totals: ExcelTotals;
}

/** What is stored per row in import_row.result_json. */
type StoredRowResult = Omit<ExcelRowOutcome, 'rowId' | 'rowNo' | 'sheet' | 'status' | 'matchId'> & {
	ops: Op[];
};

function parseRaw(row: RowRow): RawExcelRow {
	return JSON.parse(row.rawJson) as RawExcelRow;
}

function inputRows(rows: RowRow[]): ExcelInputRow[] {
	return rows.map((row) => ({
		id: row.id,
		rowNo: row.rowNo,
		sheet: row.sheet,
		status: row.status as ImportRowStatus,
		error: row.error,
		raw: parseRaw(row)
	}));
}

function fileOf(attachmentsDir: string, run: RunRow): ExcelRunFile | null {
	if (!run.fileSha256) return null;
	const storedPath = storedPathFor(run.fileSha256, 'xlsx');
	let size = 0;
	try {
		size = statSync(join(attachmentsDir, storedPath)).size;
	} catch {
		// The file is not on this machine (a restored database): the attachment keeps size 0.
	}
	return {
		sha256: run.fileSha256,
		name: run.filename ?? 'bestand.xlsx',
		size,
		storedPath
	};
}

/**
 * Is there anything for the owner to look at or decide? Otherwise the run is closed at once. A sheet
 * that is left out is only reported: on its own it gives nothing to decide.
 */
export function isActionable(outcome: ExcelOutcome): boolean {
	const { totals } = outcome;
	return (
		totals.created + totals.updated + totals.tournamentGrades + totals.needsDecision > 0 ||
		outcome.warnings.some((warning) => !warning.startsWith('sheet_absent:'))
	);
}

// --- Upload --------------------------------------------------------------------------------------

/**
 * Checks and reads the workbook, stores the original under its hash and records the run with one
 * raw row per sheet row. A refused file (not an .xlsx, too big, macros, a sheet or column missing)
 * throws ExcelUploadError before anything is stored or inserted. When nothing is left to write or
 * to decide (the same file again) the run is applied at once. Returns the run id.
 */
export function createExcelRun(
	context: RunContext,
	upload: ExcelUpload
): { runId: string; closed: boolean } {
	if (upload.bytes.byteLength === 0) throw new ExcelUploadError('no_file');
	if (!/\.xlsx$/i.test(upload.name.trim())) throw new ExcelUploadError('not_xlsx');
	if (upload.bytes.byteLength > MAX_XLSX_BYTES) throw new ExcelUploadError('too_large');

	const rows = extractRows(readWorkbook(upload.bytes));
	const now = context.now().toISOString();
	const sha256 = sha256Hex(upload.bytes);
	storeOriginal(context.attachmentsDir, sha256, upload.bytes, 'xlsx');

	const countable = rows.filter((row) => row.kind === 'match' || row.kind === 'failed').length;
	const runId = context.db.transaction(
		(tx) => {
			const run = tx
				.insert(importRun)
				.values({
					source: 'excel',
					status: 'previewed',
					filename: safeFilename(upload.name, 'bestand.xlsx'),
					fileSha256: sha256,
					startedAt: now,
					rowsTotal: countable,
					createdBy: context.userId,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: importRun.id })
				.get();
			rows.forEach((raw, index) => {
				tx.insert(importRow)
					.values({
						runId: run.id,
						sheet: raw.sheet,
						rowNo: index + 1,
						sourceKey: sourceKeyOf(raw),
						rawJson: JSON.stringify(raw),
						// Header, season and Totaal rows are kept and never imported.
						status:
							raw.kind === 'match' ? 'pending' : raw.kind === 'failed' ? 'failed' : 'skipped',
						error: raw.kind === 'failed' ? raw.code : null,
						createdAt: now,
						updatedAt: now
					})
					.run();
			});
			return run.id;
		},
		{ behavior: 'immediate' }
	);

	const { outcome } = previewExcelRun(context, runId, NO_DECISIONS, now);
	if (isActionable(outcome)) return { runId, closed: false };
	applyExcelRun(context, runId, NO_DECISIONS);
	return { runId, closed: true };
}

// --- Preview and confirm -------------------------------------------------------------------------

/** Runs the import with the given decisions and rolls everything back. Nothing is written. */
export function previewExcelRun(
	context: Pick<RunContext, 'db' | 'attachmentsDir'>,
	runId: string,
	decisions: Decisions,
	now: string = new Date().toISOString()
): { run: RunRow; outcome: ExcelOutcome } {
	const run = loadRun(context.db, runId, 'excel');
	if (run.status !== 'previewed') {
		throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
	}
	const file = fileOf(context.attachmentsDir, run);
	const outcome = previewInRollback(context.db, (tx) =>
		executeExcelImport(tx, {
			rows: inputRows(loadRows(tx, runId)),
			decisions,
			now,
			userId: null,
			file
		})
	);
	return { run, outcome };
}

function storedResult(row: ExcelRowOutcome, ops: Op[]): StoredRowResult {
	return {
		scope: row.scope,
		season: row.season,
		seq: row.seq,
		n: row.n,
		externalId: row.externalId,
		reason: row.reason,
		target: row.target,
		partner: row.partner,
		flags: row.flags,
		diffs: row.diffs,
		grades: row.grades,
		needsDecision: row.needsDecision,
		links: row.links,
		chosenLink: row.chosenLink,
		shifted: row.shifted,
		ops
	};
}

/** Applies a previewed run in one transaction. Throws RunStateError when it was already closed. */
export function applyExcelRun(
	context: RunContext,
	runId: string,
	decisions: Decisions
): ExcelOutcome {
	const at = context.now();
	const now = at.toISOString();
	return context.db.transaction(
		(tx) => {
			const run = loadRun(tx, runId, 'excel');
			if (run.status !== 'previewed') {
				throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
			}
			const outcome = executeExcelImport(tx, {
				rows: inputRows(loadRows(tx, runId)),
				decisions,
				now,
				userId: context.userId,
				file: fileOf(context.attachmentsDir, run)
			});

			for (const row of outcome.rows) {
				tx.update(importRow)
					.set({
						status: row.status,
						matchId: row.matchId,
						// A row refused at upload keeps its reason code.
						...(row.status === 'failed' ? { error: row.reason ?? 'failed' } : {}),
						resultJson: JSON.stringify(storedResult(row, outcome.journals.get(row.rowId) ?? [])),
						updatedAt: now
					})
					.where(eq(importRow.id, row.rowId))
					.run();
			}

			const count = (status: ImportRowStatus) =>
				outcome.rows.filter((row) => row.status === status).length;
			const summary: StoredSummary = {
				names: outcome.names,
				tournaments: outcome.tournaments,
				warnings: outcome.warnings,
				totals: outcome.totals
			};
			// The summary rides along with the owner's decisions: both are what the run decided.
			const stored: Decisions = { ...decisions, summary } as Decisions;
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
				decisions: stored,
				auditCount: outcome.rows.length
			});
			return outcome;
		},
		{ behavior: 'immediate' }
	);
}

// --- Discard and undo: the shared functions ------------------------------------------------------

export function discardExcelRun(context: RunContext, runId: string): void {
	discardRun(context, runId, 'excel');
}

/** Soft deletes what the run created and puts back what it changed. See undoRun. */
export function undoExcelRun(context: RunContext, runId: string): { matchesHidden: number } {
	return undoRun(context, runId, 'excel');
}

// --- Reading -------------------------------------------------------------------------------------

export function getExcelRun(
	db: AppDatabase,
	runId: string
): { run: RunRow; rows: RowRow[] } {
	return getRun(db, runId, 'excel');
}

export function listExcelRuns(db: AppDatabase, limit = 20): RunRow[] {
	return listRuns(db, limit, 'excel');
}

/** The match and failed rows of a closed run, as they were reported when it was applied. */
export function storedExcelRows(rows: RowRow[]): ExcelRowOutcome[] {
	const result: ExcelRowOutcome[] = [];
	for (const row of rows) {
		const raw = parseRaw(row);
		if (raw.kind !== 'match' && raw.kind !== 'failed') continue;
		const stored = row.resultJson ? (JSON.parse(row.resultJson) as Partial<StoredRowResult>) : {};
		result.push({
			rowId: row.id,
			rowNo: row.rowNo,
			sheet: row.sheet ?? raw.sheet,
			scope: raw.scope,
			season: raw.season,
			seq: raw.kind === 'match' ? raw.seq : null,
			n: raw.kind === 'match' ? raw.n : null,
			externalId: raw.kind === 'match' ? raw.externalId : null,
			status: row.status as ImportRowStatus,
			reason: stored.reason ?? (raw.kind === 'failed' ? raw.code : null),
			target: stored.target ?? null,
			matchId: row.matchId,
			partner: stored.partner ?? null,
			flags: stored.flags ?? [],
			diffs: stored.diffs ?? [],
			grades: stored.grades ?? [],
			needsDecision: stored.needsDecision ?? null,
			links: stored.links ?? [],
			chosenLink: stored.chosenLink ?? null,
			shifted: stored.shifted ?? null
		});
	}
	return result;
}

/** The names, tournaments, warnings and totals a closed run reported; null for a run still open. */
export function storedExcelSummary(run: RunRow): StoredSummary | null {
	if (!run.decisionsJson) return null;
	const parsed = JSON.parse(run.decisionsJson) as { summary?: StoredSummary };
	return parsed.summary ?? null;
}
