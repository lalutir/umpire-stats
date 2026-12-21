// The ledger of the Excel import: which match each sheet row (by its source key) was last applied
// to, and what the row looked like then. It is read from import_row, the raw rows that are kept
// forever, so a linked row is recognised again without any column on the match: the linked match
// keeps its own source and external id. Only applied runs count, and an undone run is out of the
// ledger (its rows are 'undone' and its run is not 'applied').
//
// Two things are kept apart. Which match a row belongs to comes from the latest applied run that
// named it. What the sheet said (the base of the next compare) comes from the latest applied run
// that wrote the row: a run that wrote nothing (the same file again, closed at once) names the match
// too, but it did not put anything there. Letting it take over the base would break an undo: the
// undo of the run before it empties what that base says is there, and the next import, seeing the
// sheet equal to the base, would leave the fields empty.

import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { DbTransaction } from '../../db/revisions';
import { importRow, importRun } from '../../db/schema';
import type { RawMatchRow } from './types';

export interface LedgerEntry {
	matchId: string;
	runId: string;
	/**
	 * The sheet row at the last import that wrote this match, to serve as the base of a three-way
	 * compare. Null when no applied run that wrote it is left (it was undone).
	 */
	raw: RawMatchRow | null;
}

/** A row that put something on its match; the other applied rows only point at it. */
function wrote(status: string): boolean {
	return status === 'created' || status === 'updated';
}

export function loadLedger(tx: DbTransaction): Map<string, LedgerEntry> {
	const rows = tx
		.select({
			sourceKey: importRow.sourceKey,
			status: importRow.status,
			matchId: importRow.matchId,
			rawJson: importRow.rawJson,
			runId: importRun.id
		})
		.from(importRow)
		.innerJoin(importRun, eq(importRow.runId, importRun.id))
		.where(
			and(
				eq(importRun.source, 'excel'),
				eq(importRun.status, 'applied'),
				isNull(importRun.deletedAt),
				isNull(importRow.deletedAt),
				isNotNull(importRow.matchId)
			)
		)
		// A later run replaces an earlier one for the same row; ids are UUID v7, so they sort by time.
		.orderBy(asc(importRun.finishedAt), asc(importRun.id), asc(importRow.rowNo))
		.all();
	const ledger = new Map<string, LedgerEntry>();
	for (const row of rows) {
		if (row.sourceKey === null) continue;
		let raw: RawMatchRow | null = null;
		if (wrote(row.status)) {
			try {
				const parsed = JSON.parse(row.rawJson) as RawMatchRow;
				raw = parsed.kind === 'match' ? parsed : null;
			} catch {
				raw = null;
			}
		} else {
			// Nothing was written: the base stays what the last writing run left, for the same match.
			const earlier = ledger.get(row.sourceKey);
			raw = earlier && earlier.matchId === row.matchId ? earlier.raw : null;
		}
		ledger.set(row.sourceKey, { matchId: row.matchId!, runId: row.runId, raw });
	}
	return ledger;
}
