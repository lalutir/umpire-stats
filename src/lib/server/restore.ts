// Putting a backup back in place of the database, for `backup.js restore <file>` (the app must be
// stopped). The current database is always kept first, as backups/pre-restore-<time>.db.
// Relative imports only: the backup CLI bundles this file.

import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	renameSync,
	rmSync,
	statSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { backupDir, snapshotInto } from './db/snapshot';

/** A refusal with a message for the operator; nothing of the current database was replaced. */
export class RestoreError extends Error {}

const REQUIRED_TABLES = ['__drizzle_migrations', 'user', 'match', 'match_revision', 'audit_log'];
const SIDE_FILES = ['-wal', '-shm'];

/** Throws unless `file` is an intact database of this app, no newer than these migrations. */
function validate(file: string, migrationsFolder: string): void {
	const latestKnown = Math.max(
		...readMigrationFiles({ migrationsFolder }).map((migration) => migration.folderMillis)
	);
	let sqlite: Database.Database | undefined;
	try {
		sqlite = new Database(file);
		const integrity = sqlite.pragma('integrity_check', { simple: true });
		if (integrity !== 'ok') {
			throw new RestoreError(`The backup failed integrity_check: ${integrity}`);
		}
		const table = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
		const missing = REQUIRED_TABLES.filter((name) => !table.get(name));
		if (missing.length > 0) {
			throw new RestoreError(`Not a database of this app: no table ${missing.join(', ')}`);
		}
		const { latest } = sqlite
			.prepare('SELECT max(created_at) AS latest FROM "__drizzle_migrations"')
			.get() as { latest: number | null };
		if (Number(latest) > latestKnown) {
			throw new RestoreError('The backup was made by a newer version of the app');
		}
	} catch (error) {
		if (error instanceof RestoreError) throw error;
		const reason = error instanceof Error ? error.message : String(error);
		throw new RestoreError(`The backup cannot be read: ${reason}`);
	} finally {
		sqlite?.close();
	}
}

const isBusy = (error: unknown) =>
	String((error as { code?: unknown }).code).startsWith('SQLITE_BUSY');

/**
 * Saves the current database to `destination`: a consistent copy, or, when it is too damaged for
 * that, the files themselves are moved there. Refuses when another process has it open.
 */
function keepCurrent(target: string, destination: string): void {
	let sqlite: Database.Database | undefined;
	let copied = false;
	try {
		sqlite = new Database(target, { timeout: 1000 });
		// only succeeds when no other connection has the file open, also from another container
		sqlite.pragma('locking_mode = EXCLUSIVE');
		sqlite.exec('BEGIN EXCLUSIVE; COMMIT');
		if (sqlite.pragma('quick_check', { simple: true }) === 'ok') {
			snapshotInto(sqlite, destination);
			copied = true;
		}
	} catch (error) {
		if (isBusy(error)) {
			throw new RestoreError(
				'The database is in use: stop the app first (docker compose stop app)'
			);
		}
		// damaged: moved aside below
	} finally {
		sqlite?.close();
	}
	if (copied) return;
	mkdirSync(dirname(destination), { recursive: true });
	for (const suffix of ['', ...SIDE_FILES]) {
		if (existsSync(target + suffix)) renameSync(target + suffix, destination + suffix);
	}
}

export interface RestoreOptions {
	source: string;
	target: string;
	migrationsFolder: string;
	now: Date;
}

/** Replaces the database by the backup. Returns where the previous database went, if there was one. */
export function restoreBackup(options: RestoreOptions): { preRestore: string | undefined } {
	const source = resolve(options.source);
	const target = resolve(options.target);
	if (!existsSync(source)) throw new RestoreError(`Backup file not found: ${source}`);
	if (source === target) throw new RestoreError('That file is the database itself');
	if (existsSync(`${source}-wal`) && statSync(`${source}-wal`).size > 0) {
		throw new RestoreError(
			`${source} has a -wal file, so it is not a complete copy. Restore a snapshot instead.`
		);
	}

	mkdirSync(dirname(target), { recursive: true });
	const staging = `${target}.restore.tmp`;
	try {
		copyFileSync(source, staging);
		// the copy takes over the source's mode: a read-only backup must not give a read-only database
		chmodSync(staging, 0o644);
		validate(staging, options.migrationsFolder);

		let preRestore: string | undefined;
		if (existsSync(target)) {
			const stamp = options.now.toISOString().replace(/[-:.]/g, '');
			const base = join(backupDir(target), `pre-restore-${stamp}`);
			preRestore = `${base}.db`;
			for (let n = 2; existsSync(preRestore); n++) preRestore = `${base}-${n}.db`;
			keepCurrent(target, preRestore);
		}
		// a leftover -wal would be replayed over the restored file
		for (const suffix of SIDE_FILES) rmSync(target + suffix, { force: true });
		renameSync(staging, target);
		return { preRestore };
	} finally {
		for (const suffix of ['', ...SIDE_FILES]) rmSync(staging + suffix, { force: true });
	}
}
