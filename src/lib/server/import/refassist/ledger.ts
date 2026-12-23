// Which match each RefAssist card (by its match id) belongs to, read from the raw rows of applied
// runs, so a match that was linked to a PDF, hand-made or Excel match is recognised again although
// that match keeps its own source and external id. Every applied row that names a match counts,
// also the unchanged and held ones: a card must keep its match after the owner edits its date or
// teams, or deletes it. The latest run wins. An undone run is out, and so is what a later run only
// inherited from it: a row applied while that run still counted, naming the same match, would
// otherwise keep a wrong link alive after the undo.

import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { DbTransaction } from '../../db/revisions';
import { importRow, importRun } from '../../db/schema';

export function loadRefassistLedger(tx: DbTransaction): Map<string, string> {
	const rows = tx
		.select({
			sourceKey: importRow.sourceKey,
			matchId: importRow.matchId,
			status: importRun.status,
			appliedAt: importRun.finishedAt,
			/** For an undone run: when it was undone. */
			changedAt: importRun.updatedAt
		})
		.from(importRow)
		.innerJoin(importRun, eq(importRow.runId, importRun.id))
		.where(
			and(
				eq(importRun.source, 'refassist'),
				inArray(importRun.status, ['applied', 'undone']),
				isNull(importRun.deletedAt),
				isNull(importRow.deletedAt),
				isNotNull(importRow.matchId)
			)
		)
		.orderBy(asc(importRun.finishedAt), asc(importRun.id), asc(importRow.rowNo))
		.all();
	const undone = rows.filter((row) => row.status === 'undone');
	const inherited = (row: (typeof rows)[number]) =>
		undone.some(
			(run) =>
				run.sourceKey === row.sourceKey &&
				run.matchId === row.matchId &&
				run.appliedAt! <= row.appliedAt! &&
				row.appliedAt! < run.changedAt
		);
	return new Map(
		rows.flatMap((row) =>
			row.sourceKey === null || row.status !== 'applied' || inherited(row)
				? []
				: [[row.sourceKey, row.matchId!] as const]
		)
	);
}
