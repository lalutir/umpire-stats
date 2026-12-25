// Match revisions: after every change to a match or its grades, a full snapshot of the match and
// all its grades (including soft-deleted ones) is stored as a match_revision row. CLAUDE.md rule 1
// asks for this, and it is what makes an edit or a delete undoable by hand.
//
// recordRevision only ever runs inside the repository's write transaction (see matches.ts), so the
// change and its revision commit together or not at all.

import { getTableColumns, max, eq } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { GradeSource, RevisionReason } from '../../enums';
import type { AppDatabase } from './client';
import {
	feedbackEntry,
	feedbackEntryRevision,
	match,
	matchGrade,
	matchNote,
	matchRevision
} from './schema';

/** The transaction handle drizzle passes to db.transaction(). */
export type DbTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

/** What the repository writes functions accept: the connection, or a transaction in progress. */
export type Database = AppDatabase | DbTransaction;

/** Bump when the shape of snapshot_json changes, so old revisions stay readable. */
export const SNAPSHOT_VERSION = 1;

/** Keys are the SQL column names (snake_case), the same as in the database and in exports. */
export interface MatchSnapshot {
	version: typeof SNAPSHOT_VERSION;
	match: Record<string, unknown>;
	grades: Array<Record<string, unknown>>;
	/** Absent in revisions written before notes had a table: see snapshotNotes. */
	notes?: Array<Record<string, unknown>>;
}

/** The note of one source as a revision holds it; an empty body is a cleared note. */
export interface SnapshotNote {
	body: string;
	authorName: string | null;
	authoredAt: string | null;
	editedAt: string | null;
}

/**
 * The notes of a revision by source: its live note rows, or, for a revision written before notes
 * had a table, the non-blank notes of its live grades.
 */
export function snapshotNotes(snapshot: MatchSnapshot): Map<GradeSource, SnapshotNote> {
	const legacy = snapshot.notes === undefined;
	const rows = snapshot.notes ?? snapshot.grades;
	const notes = new Map<GradeSource, SnapshotNote>();
	for (const row of rows) {
		if (row.deleted_at !== null) continue;
		const body = (legacy ? row.note : row.body) as string | null | undefined;
		if (legacy && !body?.trim()) continue;
		notes.set(row.source as GradeSource, {
			body: body ?? '',
			authorName: (row.author_name as string | null) ?? null,
			authoredAt: ((legacy ? row.submitted_at : row.authored_at) as string | null) ?? null,
			editedAt: legacy ? null : ((row.edited_at as string | null) ?? null)
		});
	}
	return notes;
}

export interface RevisionContext {
	/** ISO 8601 UTC time of the change, one value for the whole write. */
	now: string;
	changedBy: string | null;
}

function columnKeyed(table: SQLiteTable, row: Record<string, unknown>): Record<string, unknown> {
	const keyed: Record<string, unknown> = {};
	for (const [property, column] of Object.entries(getTableColumns(table))) {
		keyed[column.name] = row[property] ?? null;
	}
	return keyed;
}

/** The match and all its grades and notes (live and soft deleted) as they are right now. */
export function buildSnapshot(tx: DbTransaction, matchId: string): MatchSnapshot {
	const row = tx.select().from(match).where(eq(match.id, matchId)).get();
	if (!row) throw new Error(`Cannot snapshot a match that does not exist: ${matchId}`);
	const grades = tx
		.select()
		.from(matchGrade)
		.where(eq(matchGrade.matchId, matchId))
		.orderBy(matchGrade.source, matchGrade.createdAt, matchGrade.id)
		.all();
	const notes = tx
		.select()
		.from(matchNote)
		.where(eq(matchNote.matchId, matchId))
		.orderBy(matchNote.source, matchNote.createdAt, matchNote.id)
		.all();
	return {
		version: SNAPSHOT_VERSION,
		match: columnKeyed(match, row),
		grades: grades.map((grade) => columnKeyed(matchGrade, grade)),
		notes: notes.map((note) => columnKeyed(matchNote, note))
	};
}

/** The number of the newest revision of a match, 0 when it has none. */
export function latestRevision(db: Database, matchId: string): number {
	const last = db
		.select({ latest: max(matchRevision.revisionNo) })
		.from(matchRevision)
		.where(eq(matchRevision.matchId, matchId))
		.get();
	return last?.latest ?? 0;
}

/** Inserts the next revision (1, 2, 3, ...) of a match. Returns its revision_no. */
export function recordRevision(
	tx: DbTransaction,
	matchId: string,
	reason: RevisionReason,
	context: RevisionContext
): number {
	const snapshot = buildSnapshot(tx, matchId);
	const revisionNo = latestRevision(tx, matchId) + 1;
	tx.insert(matchRevision)
		.values({
			matchId,
			revisionNo,
			snapshotJson: JSON.stringify(snapshot),
			changedBy: context.changedBy,
			reason,
			createdAt: context.now,
			updatedAt: context.now
		})
		.run();
	return revisionNo;
}

export interface FeedbackEntrySnapshot {
	version: typeof SNAPSHOT_VERSION;
	entry: Record<string, unknown>;
}

/** The number of the newest revision of a feedback entry, 0 when it has none. */
export function latestFeedbackRevision(db: Database, entryId: string): number {
	const last = db
		.select({ latest: max(feedbackEntryRevision.revisionNo) })
		.from(feedbackEntryRevision)
		.where(eq(feedbackEntryRevision.entryId, entryId))
		.get();
	return last?.latest ?? 0;
}

/** Inserts the next revision of a feedback entry, inside the transaction of the change. */
export function recordFeedbackRevision(
	tx: DbTransaction,
	entryId: string,
	reason: RevisionReason,
	context: RevisionContext
): void {
	const row = tx.select().from(feedbackEntry).where(eq(feedbackEntry.id, entryId)).get();
	if (!row) throw new Error(`Cannot snapshot a feedback entry that does not exist: ${entryId}`);
	const snapshot: FeedbackEntrySnapshot = {
		version: SNAPSHOT_VERSION,
		entry: columnKeyed(feedbackEntry, row)
	};
	tx.insert(feedbackEntryRevision)
		.values({
			entryId,
			revisionNo: latestFeedbackRevision(tx, entryId) + 1,
			snapshotJson: JSON.stringify(snapshot),
			changedBy: context.changedBy,
			reason,
			createdAt: context.now,
			updatedAt: context.now
		})
		.run();
}
