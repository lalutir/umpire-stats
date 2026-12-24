// The operator commands `backup` and `restore <file>`, run with `npm run backup --` or, in the
// container, `node build/scripts/backup.js`. Relative imports only (bundled, see scripts/backup.ts).

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { backupKeepDays, createBackup } from './backup';
import { BUSY_TIMEOUT_MS, DEFAULT_MIGRATIONS_FOLDER } from './db/client';
import { databasePath } from './db/path';
import { restoreBackup } from './restore';

export const BACKUP_USAGE = `Usage:
  backup                  write today's snapshot now
  restore <backup-file>   replace the database (stop the app first)`;

export interface BackupCliOptions {
	argv: string[];
	env: Record<string, string | undefined>;
	out: (line: string) => void;
	err: (line: string) => void;
	now?: Date;
	migrationsFolder?: string;
}

/** Runs one command and returns the exit code: 0 done, 1 failed, 2 wrong usage. */
export function runBackupCli(options: BackupCliOptions): number {
	const { argv, env, out, err } = options;
	const [command, file, ...rest] = argv;
	const usable =
		rest.length === 0 && ((command === 'backup' && !file) || (command === 'restore' && file));
	if (!usable) {
		err(BACKUP_USAGE);
		return 2;
	}
	const now = options.now ?? new Date();
	try {
		const target = databasePath(env);
		if (command === 'backup') {
			if (!existsSync(target)) throw new Error(`No database at ${resolve(target)}`);
			const sqlite = new Database(target, { fileMustExist: true, timeout: BUSY_TIMEOUT_MS });
			try {
				out(`Backup written: ${createBackup(sqlite, backupKeepDays(env), now)}`);
			} finally {
				sqlite.close();
			}
		} else {
			const { preRestore } = restoreBackup({
				source: file,
				target,
				migrationsFolder: options.migrationsFolder ?? DEFAULT_MIGRATIONS_FOLDER,
				now
			});
			out(`Restored ${resolve(file)}.`);
			if (preRestore) out(`The previous database is kept as ${preRestore}`);
		}
		return 0;
	} catch (error) {
		err(`error: ${error instanceof Error ? error.message : String(error)}`);
		return 1;
	}
}
