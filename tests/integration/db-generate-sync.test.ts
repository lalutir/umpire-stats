import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../helpers/test-db';

// Two guards for the committed migrations:
//
// 1. Sync: `drizzle-kit generate` against a temp copy of ./drizzle must report no schema changes,
//    so schema.ts and the committed snapshot cannot drift apart unnoticed.
// 2. Parity: drizzle-kit keeps its own snapshot of the schema. When it plans the next table
//    rebuild it works from that snapshot, so a CHECK or a partial-index WHERE that is in the
//    database but missing from the snapshot would silently disappear. The parity test compares the
//    latest snapshot with what SQLite really has.
//
// drizzle-kit runs in a temp directory with a relative `out` (an absolute one is mangled on
// Windows) and the repository's schema.ts by absolute path. Nothing is written to ./drizzle.

const root = resolve(import.meta.dirname, '../..');
const drizzleKit = resolve(root, 'node_modules/drizzle-kit/bin.cjs');
const committed = resolve(root, 'drizzle');
const schemaFile = resolve(root, 'src/lib/server/db/schema.ts').replaceAll('\\', '/');

const workDirs: string[] = [];
afterEach(() => {
	for (const dir of workDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempCopyOfMigrations(): string {
	const dir = mkdtempSync(join(tmpdir(), 'knhb-generate-'));
	workDirs.push(dir);
	cpSync(committed, join(dir, 'drizzle'), { recursive: true });
	writeFileSync(
		join(dir, 'drizzle.config.mjs'),
		`export default { dialect: 'sqlite', schema: '${schemaFile}', out: './drizzle' };\n`
	);
	return dir;
}

function generateIn(dir: string) {
	const result = spawnSync(
		process.execPath,
		[drizzleKit, 'generate', '--config', 'drizzle.config.mjs'],
		{
			cwd: dir,
			encoding: 'utf8',
			timeout: 100_000
		}
	);
	return { ...result, output: `${result.stdout}${result.stderr}`, files: listFiles(dir) };
}

function listFiles(dir: string): string[] {
	return readdirSync(join(dir, 'drizzle'), { recursive: true, encoding: 'utf8' })
		.map((name) => name.replaceAll('\\', '/'))
		.sort();
}

describe('drizzle-kit generate', () => {
	it('reports no schema changes: the committed migrations are in sync with schema.ts', () => {
		const dir = tempCopyOfMigrations();
		const before = listFiles(dir);

		const result = generateIn(dir);

		expect(result.status, result.output).toBe(0);
		expect(result.output).toContain('No schema changes');
		expect(result.files).toEqual(before);
	}, 120_000);

	it('would notice drift: a snapshot that lacks a table makes it generate a migration', () => {
		const dir = tempCopyOfMigrations();
		const before = listFiles(dir);
		const latest = before.filter((name) => /^meta\/\d{4}_snapshot\.json$/.test(name)).at(-1)!;
		const snapshotFile = join(dir, 'drizzle', latest);
		const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8')) as {
			tables: Record<string, unknown>;
		};
		delete snapshot.tables.venue;
		writeFileSync(snapshotFile, JSON.stringify(snapshot));

		const result = generateIn(dir);

		expect(result.status, result.output).toBe(0);
		expect(result.output).not.toContain('No schema changes');
		const created = result.files.filter((name) => !before.includes(name) && name.endsWith('.sql'));
		expect(created).toHaveLength(1);
		expect(readFileSync(join(dir, 'drizzle', created[0]), 'utf8')).toContain(
			'CREATE TABLE `venue`'
		);
	}, 120_000);
});

interface SnapshotTable {
	name: string;
	checkConstraints?: Record<string, { name: string; value: string }>;
	indexes: Record<string, { name: string; isUnique: boolean; where?: string }>;
}

describe('snapshot parity with the migrated database', () => {
	const journal = JSON.parse(readFileSync(join(committed, 'meta/_journal.json'), 'utf8')) as {
		entries: Array<{ tag: string }>;
	};
	const latestTag = journal.entries.at(-1)!.tag;
	const snapshot = JSON.parse(
		readFileSync(join(committed, 'meta', `${latestTag.slice(0, 4)}_snapshot.json`), 'utf8')
	) as { tables: Record<string, SnapshotTable> };

	let t: TestDb;
	beforeAll(() => {
		t = createTestDb();
	});
	afterAll(() => t.close());
	const master = (type: string) =>
		t.sqlite
			.prepare(
				"SELECT name, tbl_name AS tbl, sql FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' AND sql IS NOT NULL"
			)
			.all(type) as Array<{ name: string; tbl: string; sql: string }>;

	it('has every table of the database in the snapshot and the other way round', () => {
		expect(Object.keys(snapshot.tables).sort()).toEqual(
			master('table')
				.map((row) => row.name)
				.sort()
		);
	});

	it('records every CHECK constraint by name, and the count matches', () => {
		const tables = master('table');
		let total = 0;
		for (const table of tables) {
			const recorded = Object.keys(snapshot.tables[table.name].checkConstraints ?? {});
			const actual = [...table.sql.matchAll(/CONSTRAINT "([^"]+)" CHECK\(/g)].map((m) => m[1]);
			expect(recorded.sort(), table.name).toEqual(actual.sort());
			total += actual.length;
		}
		expect(total).toBeGreaterThan(30);
	});

	it('records every index, and partial indexes keep their WHERE clause in the snapshot', () => {
		const indexes = master('index');
		let partial = 0;
		for (const index of indexes) {
			const recorded = snapshot.tables[index.tbl].indexes[index.name];
			expect(recorded, index.name).toBeDefined();
			expect(recorded.isUnique, index.name).toBe(/CREATE UNIQUE INDEX/i.test(index.sql));
			const actualWhere = /\sWHERE\s(.+)$/is.exec(index.sql)?.[1].trim();
			expect(recorded.where, index.name).toBe(actualWhere);
			if (actualWhere) partial += 1;
		}
		expect(partial).toBeGreaterThanOrEqual(5);
		// and no index only exists in the snapshot
		const actualNames = new Set(indexes.map((row) => row.name));
		for (const table of Object.values(snapshot.tables)) {
			for (const name of Object.keys(table.indexes)) expect(actualNames.has(name), name).toBe(true);
		}
	});
});
