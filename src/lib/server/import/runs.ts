// Life of an import run: upload (parse every file, keep the raw rows), preview (run the import and
// roll it back), confirm (run it again for real, in one transaction), discard, undo. A run is
// 'previewed' until the owner confirms or discards it, then 'applied' or 'discarded'; an applied
// run can be 'undone'. import_run and import_row are never deleted (triggers), so every uploaded
// file stays on record with what was read from it. See docs/IMPORT.md and ADR 0006.

import { and, asc, desc, eq, inArray, isNull, max } from 'drizzle-orm';
import { TransactionRollbackError } from 'drizzle-orm';
import type { ImportRowStatus, ImportRunStatus, ImportSource } from '../../enums';
import { AUDIT_ACTIONS, writeAudit } from '../auth/audit';
import type { AppDatabase } from '../db/client';
import { setGrade, softDeleteGrade, softDeleteMatch, updateMatch } from '../db/matches';
import type { Database, DbTransaction } from '../db/revisions';
import { attachment, importRow, importRun, matchRevision } from '../db/schema';
import { softDeleteAlias, softDeleteTournamentGrade } from './entities';
import { executeImport } from './execute';
import { parsePdf } from './pdf/parse';
import { safeFilename, sha256Hex, storeOriginal } from './storage';
import {
	NO_DECISIONS,
	type Decisions,
	type FileOutcome,
	type InputRow,
	type Op,
	type Outcome,
	type RawPdfRow
} from './types';

export type RunRow = typeof importRun.$inferSelect;
export type RowRow = typeof importRow.$inferSelect;

export class RunNotFoundError extends Error {
	constructor(runId: string) {
		super(`Import run ${runId} does not exist`);
		this.name = 'RunNotFoundError';
	}
}

/** The run is not in the state the action needs (already confirmed, discarded or undone). */
export class RunStateError extends Error {
	constructor(
		readonly runId: string,
		readonly status: ImportRunStatus,
		readonly needed: ImportRunStatus
	) {
		super(`Import run ${runId} is ${status}, not ${needed}`);
		this.name = 'RunStateError';
	}
}

/** An undo that would hide or overwrite later work: the matches that changed since the import. */
export class UndoBlockedError extends Error {
	constructor(readonly matchIds: string[]) {
		super(`Cannot undo: ${matchIds.length} match(es) changed since the import`);
		this.name = 'UndoBlockedError';
	}
}

export interface UploadedFile {
	name: string;
	bytes: Uint8Array;
}

export interface RunContext {
	db: AppDatabase;
	now: () => Date;
	userId: string | null;
	/** Folder of the stored originals (see storage.ts). */
	attachmentsDir: string;
	/** Keyed hash of the client address for the audit rows. */
	ipHash?: string | null;
}

function parseRaw(row: RowRow): RawPdfRow {
	return JSON.parse(row.rawJson) as RawPdfRow;
}

function inputRows(rows: RowRow[]): InputRow[] {
	return rows.map((row) => ({
		id: row.id,
		rowNo: row.rowNo,
		status: row.status as ImportRowStatus,
		raw: parseRaw(row)
	}));
}

/** The run of this source (the PDF importer by default; the Excel importer passes 'excel'). */
export function loadRun(
	db: AppDatabase | DbTransaction,
	runId: string,
	source: ImportSource = 'refassist_pdf'
): RunRow {
	const run = db
		.select()
		.from(importRun)
		.where(and(eq(importRun.id, runId), isNull(importRun.deletedAt)))
		.get();
	if (!run || run.source !== source) throw new RunNotFoundError(runId);
	return run;
}

export function loadRows(db: AppDatabase | DbTransaction, runId: string): RowRow[] {
	return db
		.select()
		.from(importRow)
		.where(and(eq(importRow.runId, runId), isNull(importRow.deletedAt)))
		.orderBy(asc(importRow.rowNo))
		.all();
}

/** Is there anything for the owner to look at or decide? Otherwise the run is closed at once. */
export function isActionable(outcome: Outcome): boolean {
	return (
		outcome.files.some((file) => file.status === 'created' || file.status === 'updated') ||
		outcome.groups.some((group) => group.conflicts.length > 0 || group.candidates.length > 0)
	);
}

// --- Upload --------------------------------------------------------------------------------------

/**
 * Parses every file, stores the originals that are real forms and records the run with one raw row
 * per file. A file that cannot be read becomes a failed row with a reason and nothing else: no
 * attachment, no match. When nothing is left to decide (everything was imported before, or failed)
 * the run is applied at once. Returns the run id.
 */
export async function createUploadRun(
	context: RunContext,
	files: UploadedFile[]
): Promise<{ runId: string; closed: boolean }> {
	const now = context.now().toISOString();
	const raws: Array<{ raw: RawPdfRow; failure: string | null }> = [];
	for (const file of files) {
		const sha256 = sha256Hex(file.bytes);
		const name = safeFilename(file.name);
		const parsed = await parsePdf(file.bytes);
		if (!parsed.ok) {
			raws.push({
				raw: {
					version: 1,
					file: { name, sha256, size: file.bytes.byteLength, storedPath: null },
					parsed: null,
					error: parsed.error
				},
				failure: `${parsed.error.code}: ${parsed.error.message}`
			});
			continue;
		}
		const storedPath = storeOriginal(context.attachmentsDir, sha256, file.bytes);
		raws.push({
			raw: {
				version: 1,
				file: { name, sha256, size: file.bytes.byteLength, storedPath },
				parsed: parsed.form,
				error: null
			},
			failure: null
		});
	}

	const runId = context.db.transaction(
		(tx) => {
			const run = tx
				.insert(importRun)
				.values({
					source: 'refassist_pdf',
					status: 'previewed',
					startedAt: now,
					rowsTotal: raws.length,
					createdBy: context.userId,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: importRun.id })
				.get();
			raws.forEach(({ raw, failure }, index) => {
				tx.insert(importRow)
					.values({
						runId: run.id,
						rowNo: index + 1,
						sourceKey: raw.file.sha256,
						rawJson: JSON.stringify(raw),
						status: failure ? 'failed' : 'pending',
						error: failure,
						createdAt: now,
						updatedAt: now
					})
					.run();
			});
			return run.id;
		},
		{ behavior: 'immediate' }
	);

	const { outcome } = previewRun(context.db, runId, NO_DECISIONS, now);
	if (isActionable(outcome)) return { runId, closed: false };
	applyRun(context, runId, NO_DECISIONS);
	return { runId, closed: true };
}

// --- Preview -------------------------------------------------------------------------------------

/**
 * Runs `fn` in an immediate transaction and rolls the transaction back, whatever `fn` wrote. What
 * comes back is what a confirmation would do right now: the preview is the real write, undone. Every
 * importer previews through this function.
 */
export function previewInRollback<T>(db: AppDatabase, fn: (tx: DbTransaction) => T): T {
	let result: T | undefined;
	try {
		db.transaction(
			(tx) => {
				result = fn(tx);
				tx.rollback();
			},
			{ behavior: 'immediate' }
		);
	} catch (error) {
		if (!(error instanceof TransactionRollbackError)) throw error;
	}
	return result as T;
}

/**
 * Runs the import with the given decisions and rolls everything back: what comes back is what
 * confirming would do right now. Nothing is written.
 */
export function previewRun(
	db: AppDatabase,
	runId: string,
	decisions: Decisions,
	now: string = new Date().toISOString()
): { run: RunRow; outcome: Outcome } {
	const run = loadRun(db, runId);
	if (run.status !== 'previewed') throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
	const outcome = previewInRollback(db, (tx) =>
		executeImport(tx, {
			rows: inputRows(loadRows(tx, runId)),
			decisions,
			now,
			userId: null
		})
	);
	return { run, outcome };
}

// --- Confirm -------------------------------------------------------------------------------------

export interface AppliedCounts {
	created: number;
	updated: number;
	skipped: number;
	failed: number;
}

/**
 * Closes a previewed run as applied: the summary counts, the decisions the owner made, and the
 * import.applied audit row (scope = the run's source). Call it in the transaction that wrote the
 * rows, so the summary and the data commit together.
 */
export function markRunApplied(
	tx: DbTransaction,
	input: {
		run: RunRow;
		at: Date;
		userId: string | null;
		ipHash?: string | null;
		counts: AppliedCounts;
		decisions: Decisions;
		/** The number in the audit detail: files for a PDF run, sheet rows for an Excel run. */
		auditCount: number;
	}
): void {
	const now = input.at.toISOString();
	tx.update(importRun)
		.set({
			status: 'applied',
			finishedAt: now,
			rowsCreated: input.counts.created,
			rowsUpdated: input.counts.updated,
			rowsSkipped: input.counts.skipped,
			rowsFailed: input.counts.failed,
			decisionsJson: JSON.stringify(input.decisions),
			updatedAt: now
		})
		.where(eq(importRun.id, input.run.id))
		.run();
	writeAudit(tx, input.at, {
		action: AUDIT_ACTIONS.importApplied,
		userId: input.userId,
		entity: 'import_run',
		entityId: input.run.id,
		ipHash: input.ipHash ?? null,
		detail: { scope: input.run.source, count: input.auditCount }
	});
}

/** Applies a previewed run in one transaction. Throws RunStateError when it was already closed. */
export function applyRun(context: RunContext, runId: string, decisions: Decisions): Outcome {
	const at = context.now();
	const now = at.toISOString();
	return context.db.transaction(
		(tx) => {
			const run = loadRun(tx, runId);
			if (run.status !== 'previewed') {
				throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
			}
			const outcome = executeImport(tx, {
				rows: inputRows(loadRows(tx, runId)),
				decisions,
				now,
				userId: context.userId
			});

			const failedAtUpload = new Map(
				loadRows(tx, runId)
					.filter((row) => row.error !== null)
					.map((row) => [row.id, row.error] as const)
			);
			for (const file of outcome.files) {
				tx.update(importRow)
					.set({
						status: file.status,
						matchId: file.matchId,
						error:
							file.status === 'failed'
								? (failedAtUpload.get(file.rowId) ?? file.reason ?? 'failed')
								: null,
						resultJson: JSON.stringify({
							reason: file.reason,
							groupId: file.groupId,
							source: file.source,
							score10: file.score10,
							ops: outcome.journals.get(file.rowId) ?? []
						}),
						updatedAt: now
					})
					.where(eq(importRow.id, file.rowId))
					.run();
			}

			const count = (status: ImportRowStatus) =>
				outcome.files.filter((file) => file.status === status).length;
			markRunApplied(tx, {
				run,
				at,
				userId: context.userId,
				ipHash: context.ipHash,
				counts: {
					created: count('created'),
					updated: count('updated'),
					skipped: count('skipped') + count('duplicate'),
					failed: count('failed')
				},
				decisions,
				auditCount: outcome.files.length
			});
			return outcome;
		},
		{ behavior: 'immediate' }
	);
}

// --- Discard -------------------------------------------------------------------------------------

/**
 * Closes a previewed run without writing anything. The raw rows stay (and so do the stored
 * originals, under their hash); the rows are marked skipped so that none stays pending.
 */
export function discardRun(
	context: RunContext,
	runId: string,
	source: ImportSource = 'refassist_pdf'
): void {
	const at = context.now();
	const now = at.toISOString();
	context.db.transaction(
		(tx) => {
			const run = loadRun(tx, runId, source);
			if (run.status !== 'previewed') {
				throw new RunStateError(runId, run.status as ImportRunStatus, 'previewed');
			}
			tx.update(importRow)
				.set({ status: 'skipped', updatedAt: now })
				.where(and(eq(importRow.runId, runId), eq(importRow.status, 'pending')))
				.run();
			tx.update(importRun)
				.set({ status: 'discarded', finishedAt: now, updatedAt: now })
				.where(eq(importRun.id, runId))
				.run();
			writeAudit(tx, at, {
				action: AUDIT_ACTIONS.importDiscarded,
				userId: context.userId,
				entity: 'import_run',
				entityId: runId,
				ipHash: context.ipHash ?? null,
				detail: { scope: run.source, count: run.rowsTotal }
			});
		},
		{ behavior: 'immediate' }
	);
}

// --- Undo ----------------------------------------------------------------------------------------

function opsOf(row: RowRow): Op[] {
	if (!row.resultJson) return [];
	const result = JSON.parse(row.resultJson) as { ops?: Op[] };
	return result.ops ?? [];
}

export function latestRevision(tx: Database, matchId: string): number {
	return (
		tx
			.select({ latest: max(matchRevision.revisionNo) })
			.from(matchRevision)
			.where(eq(matchRevision.matchId, matchId))
			.get()?.latest ?? 0
	);
}

/**
 * Walks the journal of an applied run backwards: soft deletes the matches, grades and attachments
 * it created, puts replaced grades and filled fields back, and withdraws the aliases it learned.
 * Teams, people, venues, competitions and seasons stay (other data may point at them). All or
 * nothing: when a match of the run has been changed since (its latest revision is not the one the
 * run left), nothing is undone and UndoBlockedError lists those matches.
 */
export function undoRun(
	context: RunContext,
	runId: string,
	source: ImportSource = 'refassist_pdf'
): { matchesHidden: number } {
	const at = context.now();
	const now = at.toISOString();
	const options = { now: () => now, changedBy: context.userId };
	return context.db.transaction(
		(tx) => {
			const run = loadRun(tx, runId, source);
			if (run.status !== 'applied') {
				throw new RunStateError(runId, run.status as ImportRunStatus, 'applied');
			}
			const rows = loadRows(tx, runId);
			const ops = rows.flatMap(opsOf);

			const marks = new Map<string, number>();
			for (const op of ops) {
				if (op.op === 'revision_mark') {
					marks.set(op.matchId, Math.max(marks.get(op.matchId) ?? 0, op.revisionNo));
				}
			}
			const moved = [...marks].filter(([matchId, revisionNo]) => latestRevision(tx, matchId) !== revisionNo);
			if (moved.length > 0) throw new UndoBlockedError(moved.map(([matchId]) => matchId));

			let matchesHidden = 0;
			for (const op of [...ops].reverse()) {
				switch (op.op) {
					case 'grade_added':
						softDeleteGrade(tx, op.matchId, op.source, options);
						break;
					case 'grade_replaced':
					case 'grade_linked': {
						const before = op.before as {
							score10: number;
							formVersion: never;
							itemScoresJson: string | null;
							rawTotal: number | null;
							rawMax: number | null;
							note: string | null;
							submittedAt: string | null;
							authorName: string | null;
							attachmentId: string | null;
						};
						setGrade(
							tx,
							op.matchId,
							{
								source: op.source,
								score10: before.score10,
								formVersion: before.formVersion,
								itemScores: before.itemScoresJson ? JSON.parse(before.itemScoresJson) : null,
								rawTotal: before.rawTotal,
								rawMax: before.rawMax,
								note: before.note,
								submittedAt: before.submittedAt,
								authorName: before.authorName,
								attachmentId: before.attachmentId
							},
							options
						);
						break;
					}
					case 'attachment_created':
						tx.update(attachment)
							.set({ deletedAt: now, updatedAt: now })
							.where(and(eq(attachment.id, op.attachmentId), isNull(attachment.deletedAt)))
							.run();
						break;
					case 'match_filled':
						updateMatch(tx, op.matchId, op.before, options);
						break;
					case 'match_created':
					case 'match_restored':
						softDeleteMatch(tx, op.matchId, options);
						matchesHidden += 1;
						break;
					case 'alias_created':
						softDeleteAlias(tx, op.table, op.id, now);
						break;
					case 'tournament_grade_added':
						softDeleteTournamentGrade(tx, op.id, now);
						break;
					case 'revision_mark':
						break;
				}
			}

			tx.update(importRow)
				.set({ status: 'undone', updatedAt: now })
				.where(
					and(
						eq(importRow.runId, runId),
						inArray(importRow.status, ['created', 'updated'])
					)
				)
				.run();
			tx.update(importRun)
				.set({ status: 'undone', updatedAt: now })
				.where(eq(importRun.id, runId))
				.run();
			writeAudit(tx, at, {
				action: AUDIT_ACTIONS.importUndone,
				userId: context.userId,
				entity: 'import_run',
				entityId: runId,
				ipHash: context.ipHash ?? null,
				detail: { scope: run.source, count: matchesHidden }
			});
			return { matchesHidden };
		},
		{ behavior: 'immediate' }
	);
}

// --- Reading -------------------------------------------------------------------------------------

/** What a closed run shows: one line per file, from the stored rows. */
export function storedFiles(rows: RowRow[]): FileOutcome[] {
	return rows.map((row) => {
		const raw = parseRaw(row);
		const result = row.resultJson
			? (JSON.parse(row.resultJson) as {
					reason?: string | null;
					groupId?: string | null;
					source?: FileOutcome['source'];
					score10?: number | null;
				})
			: {};
		return {
			rowId: row.id,
			rowNo: row.rowNo,
			fileName: raw.file.name,
			status: row.status as ImportRowStatus,
			reason: result.reason ?? raw.error?.code ?? null,
			kind: raw.parsed?.kind ?? null,
			template: raw.parsed?.template ?? null,
			source: result.source ?? null,
			score10: result.score10 ?? raw.parsed?.score10 ?? null,
			groupId: result.groupId ?? null,
			matchId: row.matchId
		};
	});
}

export function getRun(
	db: AppDatabase,
	runId: string,
	source: ImportSource = 'refassist_pdf'
): { run: RunRow; rows: RowRow[] } {
	return { run: loadRun(db, runId, source), rows: loadRows(db, runId) };
}

export function listRuns(
	db: AppDatabase,
	limit = 20,
	source: ImportSource = 'refassist_pdf'
): RunRow[] {
	return db
		.select()
		.from(importRun)
		.where(and(eq(importRun.source, source), isNull(importRun.deletedAt)))
		.orderBy(desc(importRun.startedAt))
		.limit(limit)
		.all();
}
