// Consistent copies of the database file (docs/decisions/0011-deployment-like-fiesta.md): the
// building block of the daily snapshots and the copy made before a migration changes an existing
// database. VACUUM INTO reads one consistent state, also while the app is writing.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { fill } from '../../i18n/format';
import { nl } from '../../i18n/nl';
import { amsterdamDate } from '../../time';

/** The folder for snapshots and safety copies, next to the database file (/data/backups). */
export function backupDir(databaseFile: string): string {
	return join(dirname(databaseFile), 'backups');
}

/**
 * Writes a copy of the database to a temporary file next to `destination` and returns that path.
 * The caller renames it into place (or discards it), so a half-written copy never gets the name
 * of a backup.
 */
function writeTemporaryCopy(sqlite: Database.Database, destination: string): string {
	const temporary = `${destination}.${process.pid}.tmp`;
	mkdirSync(dirname(destination), { recursive: true });
	try {
		rmSync(temporary, { force: true });
		sqlite.prepare('VACUUM INTO ?').run(temporary);
	} catch (error) {
		discard(temporary);
		throw error;
	}
	return temporary;
}

/** Best effort: the error that made the copy useless matters more than the cleanup. */
function discard(temporary: string): void {
	try {
		rmSync(temporary, { force: true });
	} catch {
		// nothing to add to the original error
	}
}

/** A consistent copy of the database at `destination`, replacing what is there. */
export function snapshotInto(sqlite: Database.Database, destination: string): void {
	renameSync(writeTemporaryCopy(sqlite, destination), destination);
}

/**
 * Before pending migrations change an existing database, writes
 * backups/pre-migrate-v<applied migrations>-<date>.db and returns its path. A new or up-to-date
 * database gets none. An earlier copy with other content is never overwritten (a number is
 * added); the same content is not stored twice, so a restart loop does not fill the disk. Throws
 * when the copy cannot be written: the caller must not migrate then.
 */
export function copyBeforeMigrating(
	sqlite: Database.Database,
	migrationsFolder: string,
	now: Date = new Date()
): string | undefined {
	if (sqlite.memory) return undefined;
	const tracked = sqlite
		.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
		.get();
	if (!tracked) return undefined;
	const applied = sqlite
		.prepare('SELECT count(*) AS n, max(created_at) AS latest FROM "__drizzle_migrations"')
		.get() as { n: number; latest: number | null };
	if (applied.n === 0) return undefined;
	const pending = readMigrationFiles({ migrationsFolder }).some(
		(migration) => migration.folderMillis > Number(applied.latest)
	);
	if (!pending) return undefined;

	const base = join(backupDir(sqlite.name), `pre-migrate-v${applied.n}-${amsterdamDate(now)}`);
	try {
		const temporary = writeTemporaryCopy(sqlite, `${base}.db`);
		let destination = `${base}.db`;
		for (let n = 2; existsSync(destination); n++) {
			if (readFileSync(destination).equals(readFileSync(temporary))) {
				discard(temporary);
				return destination;
			}
			destination = `${base}-${n}.db`;
		}
		renameSync(temporary, destination);
		return destination;
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(fill(nl.cli.preMigrateFailed, { path: `${base}.db`, reason }), {
			cause: error
		});
	}
}
