// Daily database snapshots written by the app itself: backups/knhb-YYYY-MM-DD.db next to the
// database (Europe/Amsterdam date), the newest BACKUP_KEEP_DAYS kept. Only files with exactly that
// name pattern are ever rotated: this is no retention of user data (the database keeps everything),
// and pre-migrate, pre-restore and any other file are left alone. Relative imports only: the
// backup CLI bundles this file (scripts/backup.ts).

import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { fill } from '../i18n/format';
import { nl } from '../i18n/nl';
import { amsterdamDate } from '../time';
import { backupDir, snapshotInto } from './db/snapshot';

export const DEFAULT_KEEP_DAYS = 14;
const CHECK_INTERVAL_MS = 30 * 60_000;

const SNAPSHOT = /^knhb-\d{4}-\d{2}-\d{2}\.db$/;
const SNAPSHOT_LEFTOVER = /^knhb-\d{4}-\d{2}-\d{2}\.db\.\d+\.tmp$/;

/** BACKUP_KEEP_DAYS as a positive whole number; unset or empty means 14. */
export function backupKeepDays(env: Record<string, string | undefined>): number {
	const value = env.BACKUP_KEEP_DAYS?.trim();
	if (!value) return DEFAULT_KEEP_DAYS;
	const days = Number(value);
	if (!/^\d+$/.test(value) || days < 1) {
		throw new Error(fill(nl.cli.backup.keepDays, { value }));
	}
	return days;
}

export function snapshotName(now: Date): string {
	return `knhb-${amsterdamDate(now)}.db`;
}

export interface SnapshotStatus {
	/** 'stale': the newest snapshot is older than yesterday (Europe/Amsterdam). */
	state: 'none' | 'current' | 'stale';
	/** YYYY-MM-DD of the newest daily snapshot. */
	date: string | null;
}

/** The newest daily snapshot, by the names in the local backups folder. */
export function latestSnapshot(databaseFile: string, now: Date): SnapshotStatus {
	let names: string[] = [];
	if (databaseFile !== ':memory:') {
		try {
			names = readdirSync(backupDir(databaseFile));
		} catch {
			// no folder, or not readable: there is no snapshot to show
		}
	}
	const newest = names
		.filter((name) => SNAPSHOT.test(name))
		.sort()
		.at(-1);
	if (!newest) return { state: 'none', date: null };
	const date = newest.slice('knhb-'.length, -'.db'.length);
	// calendar arithmetic on the local date, so a clock change does not shift it
	const [year, month, day] = amsterdamDate(now).split('-').map(Number);
	const yesterday = new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
	return { state: date < yesterday ? 'stale' : 'current', date };
}

/** Keeps the newest `keep` snapshots and clears the leftovers of interrupted ones. */
function rotate(dir: string, keep: number): void {
	const names = readdirSync(dir);
	const old = names
		.filter((name) => SNAPSHOT.test(name))
		.sort()
		.reverse()
		.slice(keep);
	for (const name of old) rmSync(join(dir, name), { force: true });
	for (const name of names.filter((name) => SNAPSHOT_LEFTOVER.test(name))) {
		const path = join(dir, name);
		// one that is being written is seconds old
		if (Date.now() - statSync(path).mtimeMs > 3_600_000) rmSync(path, { force: true });
	}
}

/** Writes (or rewrites) the snapshot of today, rotates, and returns the file path. */
export function createBackup(sqlite: Database.Database, keep: number, now: Date): string {
	const dir = backupDir(sqlite.name);
	const path = join(dir, snapshotName(now));
	snapshotInto(sqlite, path);
	rotate(dir, keep);
	return path;
}

/**
 * Writes the snapshot of today if it is missing, now and then every 30 minutes. A failure is
 * logged and tried again at the next check; it never stops the app. Returns a stop function.
 */
export function startBackups(
	sqlite: Database.Database,
	env: Record<string, string | undefined>,
	options: { now?: () => Date; log?: (message: string) => void } = {}
): () => void {
	const keep = backupKeepDays(env);
	const now = options.now ?? (() => new Date());
	const log = options.log ?? ((message: string) => console.error(message));
	if (sqlite.memory) return () => {};

	const check = () => {
		if (!sqlite.open) return;
		try {
			const at = now();
			if (!existsSync(join(backupDir(sqlite.name), snapshotName(at)))) {
				createBackup(sqlite, keep, at);
			}
		} catch (error) {
			log(`Database backup failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	};
	check();
	const timer = setInterval(check, CHECK_INTERVAL_MS);
	timer.unref();
	return () => clearInterval(timer);
}
