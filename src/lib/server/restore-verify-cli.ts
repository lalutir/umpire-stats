// The operator command `restore:verify <backup.db>` (or, in the container,
// `node build/scripts/restore-verify.js`): is this backup intact, and does it hold no more than the
// live database? Both files are opened read-only and nothing is changed. Data is never deleted, so
// a table with more rows in the backup than live means something is wrong; fewer rows only means
// the backup is older. Relative imports only (bundled, see scripts/restore-verify.ts).

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { fill } from '../i18n/format';
import { nl } from '../i18n/nl';
import { databasePath } from './db/path';
import { quoteIdentifier, tableNames } from './db/tables';

const text = nl.cli.verify;
export const RESTORE_VERIFY_USAGE = text.usage;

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
	if (backup === undefined) return [text.missingInBackup, false];
	if (live === undefined) return [text.missingInLive, false];
	if (backup > live) return [text.moreRows, false];
	return [backup < live ? fill(text.newer, { count: live - backup }) : text.ok, true];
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
		if (!existsSync(backupFile)) throw new Error(fill(nl.cli.backupNotFound, { path: backupFile }));
		if (!existsSync(liveFile)) throw new Error(fill(nl.cli.noDatabase, { path: liveFile }));
		if (sameFile(backupFile, liveFile)) throw new Error(nl.cli.sameFile);
		if (statSync(`${backupFile}-wal`, { throwIfNoEntry: false })?.size) {
			throw new Error(fill(nl.cli.hasWal, { path: backupFile }));
		}

		backup = open(backupFile);
		const integrity = backup.pragma('integrity_check', { simple: true });
		out(fill(text.backup, { path: backupFile }));
		out(fill(text.live, { path: liveFile }));
		out(fill(text.integrity, { result: String(integrity) }));
		if (integrity !== 'ok') {
			out(text.failed);
			return 1;
		}
		const inBackup = rowCounts(backup);
		live = open(liveFile);
		const inLive = rowCounts(live);

		const tables = [...new Set([...inBackup.keys(), ...inLive.keys()])].sort();
		const width = Math.max(5, ...tables.map((table) => table.length));
		const line = (table: string, a: string | number, b: string | number, note: string) =>
			out(`${table.padEnd(width)}  ${String(a).padStart(8)}  ${String(b).padStart(8)}  ${note}`);
		line(text.table, text.backupColumn, text.liveColumn, text.status);
		let passed = tables.length > 0;
		for (const table of tables) {
			const [note, ok] = status(inBackup.get(table), inLive.get(table));
			passed &&= ok;
			line(table, inBackup.get(table) ?? '-', inLive.get(table) ?? '-', note);
		}
		out(passed ? text.passed : text.failed);
		return passed ? 0 : 1;
	} catch (error) {
		err(fill(nl.cli.failed, { reason: error instanceof Error ? error.message : String(error) }));
		return 1;
	} finally {
		backup?.close();
		live?.close();
	}
}
