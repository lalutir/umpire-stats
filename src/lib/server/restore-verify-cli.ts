// The operator command `restore:verify <backup.db>` (or, in the container,
// `node build/scripts/restore-verify.js`): is this backup intact, and does it hold no more than the
// live database? Both files are opened read-only and nothing is changed. Data is never deleted, so
// a table with more rows in the backup than live means something is wrong; fewer rows only means
// the backup is older. Relative imports only (bundled, see scripts/restore-verify.ts).

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { databasePath } from './db/path';
import { quoteIdentifier, tableNames } from './db/tables';

export const RESTORE_VERIFY_USAGE = `Usage:
  restore:verify <backup-file>   check a backup against the live database (DATABASE_PATH)`;

export interface RestoreVerifyOptions {
	argv: string[];
	env: Record<string, string | undefined>;
	out: (line: string) => void;
	err: (line: string) => void;
}

const open = (file: string) => new Database(file, { readonly: true, fileMustExist: true });

/** Row count per table, read from one state of the database. */
function rowCounts(sqlite: Database.Database): Map<string, number> {
	const count = (table: string) =>
		sqlite
			.prepare(`SELECT count(*) FROM ${quoteIdentifier(table)}`)
			.pluck()
			.get() as number;
	return sqlite.transaction(
		() => new Map(tableNames(sqlite).map((table) => [table, count(table)]))
	)();
}

function status(backup: number | undefined, live: number | undefined): [string, boolean] {
	if (backup === undefined) return ['MISSING IN BACKUP', false];
	if (live === undefined) return ['MISSING IN LIVE', false];
	if (backup > live) return ['MORE ROWS THAN LIVE', false];
	return [backup < live ? `ok, ${live - backup} newer in live` : 'ok', true];
}

function sameFile(a: string, b: string): boolean {
	const one = statSync(a, { bigint: true });
	const two = statSync(b, { bigint: true });
	return one.dev === two.dev && one.ino === two.ino;
}

/** Returns the exit code: 0 the backup passed, 1 it did not (or an error), 2 wrong usage. */
export function runRestoreVerifyCli(options: RestoreVerifyOptions): number {
	const { argv, env, out, err } = options;
	if (argv.length !== 1 || !argv[0]) {
		err(RESTORE_VERIFY_USAGE);
		return 2;
	}
	const backupFile = resolve(argv[0]);
	const liveFile = resolve(databasePath(env));
	let backup: Database.Database | undefined;
	let live: Database.Database | undefined;
	try {
		if (!existsSync(backupFile)) throw new Error(`Backup file not found: ${backupFile}`);
		if (!existsSync(liveFile)) throw new Error(`No database at ${liveFile}`);
		if (sameFile(backupFile, liveFile)) throw new Error('That file is the database itself');
		if (statSync(`${backupFile}-wal`, { throwIfNoEntry: false })?.size) {
			throw new Error(`${backupFile} has a -wal file, so it is not a complete copy`);
		}

		backup = open(backupFile);
		const integrity = backup.pragma('integrity_check', { simple: true });
		out(`backup: ${backupFile}`);
		out(`live:   ${liveFile}`);
		out(`integrity_check: ${integrity}`);
		if (integrity !== 'ok') {
			out('result: FAILED');
			return 1;
		}
		const inBackup = rowCounts(backup);
		live = open(liveFile);
		const inLive = rowCounts(live);

		const tables = [...new Set([...inBackup.keys(), ...inLive.keys()])].sort();
		const width = Math.max(5, ...tables.map((table) => table.length));
		const line = (table: string, a: string | number, b: string | number, note: string) =>
			out(`${table.padEnd(width)}  ${String(a).padStart(8)}  ${String(b).padStart(8)}  ${note}`);
		line('table', 'backup', 'live', 'status');
		let passed = tables.length > 0;
		for (const table of tables) {
			const [note, ok] = status(inBackup.get(table), inLive.get(table));
			passed &&= ok;
			line(table, inBackup.get(table) ?? '-', inLive.get(table) ?? '-', note);
		}
		out(`result: ${passed ? 'ok' : 'FAILED'}`);
		return passed ? 0 : 1;
	} catch (error) {
		err(`error: ${error instanceof Error ? error.message : String(error)}`);
		return 1;
	} finally {
		backup?.close();
		live?.close();
	}
}
