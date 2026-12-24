// The full export (docs/decisions/0012-full-export.md): one ZIP with a CSV per table, data.json
// with all of them, the stored original files and a manifest with row counts and SHA-256 hashes.
// All rows come from one copy of the database (VACUUM INTO), so they show one consistent state. The
// copy holds everything, secrets included: it lives in export-tmp/ next to the database only while
// the download runs, and leftovers are swept at the next export and at app start.

import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { describeError } from '../errors';
import { amsterdamDate } from '../../time';
import { snapshotInto } from '../db/snapshot';
import { quoteIdentifier, tableNames } from '../db/tables';
import { sha256Hex, storedPathFor } from '../import/storage';
import { toCsv, type ExportValue } from './csv';
import { createZipWriter, ZIP_MAX_BYTES, ZIP_MAX_ENTRIES } from './zip';

export const EXPORT_FORMAT_VERSION = 1;

/** Authentication secrets: the rows are exported, these columns are not. */
export const OMITTED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
	user: ['password_hash', 'totp_secret_encrypted'],
	session: ['token_hash'],
	recovery_code: ['code_hash']
};

const LEFTOVER = /^export-/;
const STALE_AFTER_MS = 3_600_000;

export interface AttachmentProblem {
	storedPath: string;
	problem: 'missing' | 'invalid_path' | 'hash_mismatch';
}

export interface ExportManifest {
	formatVersion: number;
	createdAt: string;
	files: { path: string; size: number; sha256: string }[];
	tables: Record<string, number>;
	omittedColumns: string[];
	attachmentProblems: AttachmentProblem[];
}

interface Original {
	sha256: string;
	storedPath: string;
}

function exportTmpDir(databaseFile: string): string {
	return join(dirname(databaseFile), 'export-tmp');
}

/** Removes copies left behind by a crash or an abandoned download. Never throws. */
export function sweepExportLeftovers(databaseFile: string, olderThanMs = 0): void {
	const dir = exportTmpDir(databaseFile);
	try {
		for (const name of readdirSync(dir).filter((name) => LEFTOVER.test(name))) {
			const path = join(dir, name);
			try {
				if (Date.now() - statSync(path).mtimeMs >= olderThanMs) rmSync(path, { force: true });
			} catch {
				// in use or gone: the next sweep tries again
			}
		}
	} catch {
		// no folder yet: nothing to sweep
	}
}

function readTable(copy: Database.Database, table: string) {
	const omitted = OMITTED_COLUMNS[table] ?? [];
	const columns = (copy.pragma(`table_info(${quoteIdentifier(table)})`) as { name: string }[])
		.map((column) => column.name)
		.filter((name) => !omitted.includes(name));
	const rows = copy
		.prepare(
			`SELECT ${columns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(table)} ORDER BY rowid`
		)
		.all() as Record<string, ExportValue>[];
	return { columns, rows };
}

/** One entry per stored file, soft-deleted attachment rows included. */
function originals(copy: Database.Database): Original[] {
	const rows = copy
		.prepare('SELECT sha256, stored_path AS storedPath FROM attachment ORDER BY rowid')
		.all() as Original[];
	return [...new Map(rows.map((row) => [row.storedPath, row])).values()];
}

/** Only the path the app itself would have written: nothing else is read from disk. */
function validPath({ sha256, storedPath }: Original): boolean {
	return (
		storedPath === storedPathFor(sha256, 'pdf') || storedPath === storedPathFor(sha256, 'xlsx')
	);
}

/** Refuses before the response starts what the ZIP writer would refuse halfway. */
function preflight(copy: Database.Database, copyFile: string, attachmentsDir: string): void {
	const files = originals(copy);
	const entries = tableNames(copy).length + files.length + 2;
	// CSV and JSON together repeat the data; eight times the database is a generous upper bound
	let bytes = statSync(copyFile).size * 8;
	for (const file of files.filter(validPath)) {
		bytes += statSync(join(attachmentsDir, file.storedPath), { throwIfNoEntry: false })?.size ?? 0;
	}
	if (entries > ZIP_MAX_ENTRIES || bytes > ZIP_MAX_BYTES) {
		throw new Error('The data is too large for one export ZIP');
	}
}

/** The bytes of the ZIP, one file at a time. */
function* zipChunks(
	copy: Database.Database,
	attachmentsDir: string,
	now: Date
): Generator<Buffer, void, void> {
	const zip = createZipWriter(now);
	const manifest: ExportManifest = {
		formatVersion: EXPORT_FORMAT_VERSION,
		createdAt: now.toISOString(),
		files: [],
		tables: {},
		omittedColumns: Object.entries(OMITTED_COLUMNS).flatMap(([table, columns]) =>
			columns.map((column) => `${table}.${column}`)
		),
		attachmentProblems: []
	};
	const add = (path: string, data: Buffer, store = false) => {
		manifest.files.push({ path, size: data.length, sha256: sha256Hex(data) });
		return Buffer.concat(zip.entry(path, data, { store }));
	};

	const json: string[] = [];
	for (const table of tableNames(copy)) {
		const { columns, rows } = readTable(copy, table);
		manifest.tables[table] = rows.length;
		json.push(`${JSON.stringify(table)}:${JSON.stringify(rows)}`);
		yield add(`csv/${table}.csv`, Buffer.from(toCsv(columns, rows)));
	}
	yield add('data.json', Buffer.from(`{"tables":{${json.join(',')}}}\n`));

	for (const original of originals(copy)) {
		const { storedPath } = original;
		const report = (problem: AttachmentProblem['problem']) =>
			manifest.attachmentProblems.push({ storedPath, problem });
		if (!validPath(original)) {
			report('invalid_path');
			continue;
		}
		let data: Buffer;
		try {
			data = readFileSync(join(attachmentsDir, storedPath));
		} catch (error) {
			// the manifest says only that it is not there; anything else needs the operator
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
				console.error(`Export could not read ${storedPath}`, describeError(error));
			}
			report('missing');
			continue;
		}
		// still included: a damaged original is better than none
		if (sha256Hex(data) !== original.sha256) report('hash_mismatch');
		yield add(`attachments/${storedPath}`, data, true);
	}

	const last = Buffer.from(`${JSON.stringify(manifest, null, '\t')}\n`);
	yield Buffer.concat(zip.entry('manifest.json', last));
	yield zip.finish();
}

export interface Export {
	filename: string;
	stream: ReadableStream<Uint8Array>;
}

export function createExport(
	sqlite: Database.Database,
	options: { attachmentsDir: string; now: Date }
): Export {
	if (sqlite.memory) throw new Error('An in-memory database cannot be exported');
	const { attachmentsDir, now } = options;
	sweepExportLeftovers(sqlite.name, STALE_AFTER_MS);
	const dir = exportTmpDir(sqlite.name);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	chmodSync(dir, 0o700);
	const file = join(dir, `export-${randomUUID()}.db`);

	let copy: Database.Database | undefined;
	const cleanup = () => {
		copy?.close();
		copy = undefined;
		try {
			rmSync(file, { force: true });
		} catch {
			// swept later
		}
	};

	let chunks: Generator<Buffer, void, void>;
	try {
		snapshotInto(sqlite, file);
		chmodSync(file, 0o600);
		copy = new Database(file, { readonly: true, fileMustExist: true });
		preflight(copy, file, attachmentsDir);
		chunks = zipChunks(copy, attachmentsDir, now);
	} catch (error) {
		cleanup();
		throw error;
	}

	const stream = new ReadableStream<Uint8Array>({
		pull(controller) {
			try {
				const next = chunks.next();
				if (next.done) {
					cleanup();
					controller.close();
				} else {
					controller.enqueue(next.value);
				}
			} catch (error) {
				// the response has started, so the server log is the only place this shows up
				console.error('Export failed while streaming', describeError(error));
				cleanup();
				controller.error(error);
			}
		},
		cancel() {
			chunks.return();
			cleanup();
		}
	});
	return { filename: `knhb-export-${amsterdamDate(now)}.zip`, stream };
}
