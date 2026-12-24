// Table listing for tools that walk every table of a database (export, restore check). Relative
// imports only: the restore check CLI bundles this file.

import type Database from 'better-sqlite3';

export const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Every table except SQLite's own, by name. */
export function tableNames(sqlite: Database.Database): string[] {
	return sqlite
		.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite!_%' ESCAPE '!' ORDER BY name"
		)
		.pluck()
		.all() as string[];
}
