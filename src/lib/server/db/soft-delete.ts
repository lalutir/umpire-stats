// Soft delete (CLAUDE.md rule 1): rows are never physically deleted, a delete sets deleted_at.
// These helpers are the read side: default queries leave deleted rows out, and an explicit
// `includeDeleted` option brings them back. There is deliberately no helper that deletes.

import { isNull, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

export interface ReadOptions {
	/** Include rows that were soft deleted. Default false. */
	includeDeleted?: boolean;
}

interface SoftDeletable {
	deletedAt: SQLiteColumn;
}

/** Condition for rows that are not soft deleted. */
export function notDeleted(table: SoftDeletable): SQL {
	return isNull(table.deletedAt);
}

/**
 * Condition to put in a where clause: not-deleted by default, nothing when the caller asked for
 * deleted rows too. `and()` ignores the undefined.
 */
export function visible(table: SoftDeletable, options: ReadOptions = {}): SQL | undefined {
	return options.includeDeleted ? undefined : notDeleted(table);
}
