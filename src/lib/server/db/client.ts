// Opening the database and applying migrations. Nothing here runs at import time: the auth step
// is the first caller, and /healthz stays free of database state.

import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fill } from '../../i18n/format';
import { nl } from '../../i18n/nl';
import { databasePath } from './path';
import * as schema from './schema';
import { copyBeforeMigrating } from './snapshot';

/** The Drizzle handle plus the raw better-sqlite3 connection ($client). */
export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/** Same folder as drizzle.config.ts; the Docker image copies it to ./drizzle. */
export const DEFAULT_MIGRATIONS_FOLDER = './drizzle';

/** Milliseconds a writer waits for the lock before giving up with SQLITE_BUSY. */
export const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens (and creates if needed) the SQLite database with the settings every connection needs:
 * WAL journal, foreign keys on, and a busy timeout. Does not run migrations.
 * `:memory:` gives a throwaway database (journal mode stays 'memory').
 */
export function openDatabase(file: string = databasePath()): AppDatabase {
	const sqlite = new Database(file);
	try {
		sqlite.pragma('journal_mode = WAL');
		sqlite.pragma('foreign_keys = ON');
		sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
	} catch (error) {
		sqlite.close();
		throw error;
	}
	return drizzle(sqlite, { schema });
}

/**
 * Applies the committed migrations in `folder` that have not run yet (idempotent).
 *
 * An existing database that is about to change is copied to backups/ first (snapshot.ts); if
 * that copy cannot be written, this throws and nothing is changed.
 *
 * Foreign keys are switched off around the migrator: SQLite ignores PRAGMA foreign_keys inside a
 * transaction, and the migrator runs in one. A later table-rebuild migration (create __new_x,
 * copy, DROP TABLE x, rename) of a table that other tables reference would otherwise fail on the
 * RESTRICT foreign keys. Afterwards foreign_key_check must come back empty and foreign keys are
 * switched on again, also when a migration throws.
 *
 * `drizzle-kit migrate` (npm run db:migrate) keeps foreign keys on, so migrations that rebuild a
 * referenced table must be applied through this function (see ADR 0005).
 */
export function migrateDatabase(db: AppDatabase, folder: string = DEFAULT_MIGRATIONS_FOLDER): void {
	const sqlite = db.$client;
	copyBeforeMigrating(sqlite, folder);
	sqlite.pragma('foreign_keys = OFF');
	try {
		migrate(db, { migrationsFolder: folder });
		const violations = sqlite.pragma('foreign_key_check') as unknown[];
		if (violations.length > 0) {
			const sample = JSON.stringify(violations.slice(0, 5));
			throw new Error(fill(nl.cli.foreignKeys, { count: violations.length, sample }));
		}
	} finally {
		sqlite.pragma('foreign_keys = ON');
	}
}
