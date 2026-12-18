// Helpers for tests that need a real, migrated SQLite database.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect } from 'vitest';
import { migrateDatabase, openDatabase, type AppDatabase } from '../../src/lib/server/db/client';
import { uuidv7 } from '../../src/lib/uuid';

export const MIGRATIONS_FOLDER = resolve(import.meta.dirname, '../../drizzle');

export interface TestDb {
	db: AppDatabase;
	/** The raw better-sqlite3 connection: raw errors, no DrizzleQueryError wrapping. */
	sqlite: AppDatabase['$client'];
	/** Closes the connection and removes the temp directory (if any). */
	close(): void;
}

/** A fresh in-memory database with all committed migrations applied. */
export function createTestDb(): TestDb {
	const db = openDatabase(':memory:');
	migrateDatabase(db, MIGRATIONS_FOLDER);
	return { db, sqlite: db.$client, close: () => db.$client.close() };
}

/**
 * A fresh database file in a temp directory (WAL needs a real file). With `migrate: false` the
 * database is empty. Close the connection before the directory is removed: on Windows an open
 * database keeps its -wal and -shm files locked.
 */
export function createFileTestDb(options: { migrate?: boolean } = {}): TestDb & { file: string } {
	const dir = mkdtempSync(join(tmpdir(), 'knhb-db-'));
	const file = join(dir, 'test.db');
	const db = openDatabase(file);
	if (options.migrate !== false) migrateDatabase(db, MIGRATIONS_FOLDER);
	return {
		db,
		sqlite: db.$client,
		file,
		close() {
			if (db.$client.open) db.$client.close();
			rmSync(dir, { recursive: true, force: true });
		}
	};
}

type Row = Record<string, unknown>;

/**
 * Inserts one row with the raw connection (bound parameters, no drizzle). Supplies a UUID v7 id
 * unless the row has one; timestamps come from the column defaults. Returns the id.
 */
export function rawInsert(
	sqlite: TestDb['sqlite'],
	table: string,
	row: Row,
	prefix: 'INSERT' | 'INSERT OR REPLACE' = 'INSERT'
): string {
	const values = { id: uuidv7(), ...row };
	const columns = Object.keys(values);
	sqlite
		.prepare(
			`${prefix} INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
		)
		.run(...Object.values(values));
	return values.id as string;
}

/** An error followed by its causes, outermost first (at most 10 deep). */
function causeChain(error: unknown): unknown[] {
	const chain: unknown[] = [];
	for (
		let current = error;
		current && chain.length < 10;
		current = (current as { cause?: unknown }).cause
	) {
		chain.push(current);
	}
	return chain;
}

/** The SQLite error code of an error or of the driver error wrapped inside a DrizzleQueryError. */
export function sqliteErrorCode(error: unknown): string | undefined {
	for (const entry of causeChain(error)) {
		const code = (entry as { code?: unknown }).code;
		if (typeof code === 'string' && code.startsWith('SQLITE_')) return code;
	}
	return undefined;
}

/** Messages of an error and its causes, joined. */
export function errorText(error: unknown): string {
	return causeChain(error)
		.filter((entry): entry is Error => entry instanceof Error)
		.map((entry) => entry.message)
		.join(' | ');
}

/**
 * Expects `fn` to throw a SQLite error with the given code (read from the cause chain, because
 * drizzle wraps driver errors in DrizzleQueryError). `detail` must appear in the message, for
 * example the name of the CHECK constraint.
 */
export function expectConstraint(fn: () => unknown, code: string, detail?: string): void {
	let thrown: unknown;
	try {
		fn();
	} catch (error) {
		thrown = error;
	}
	expect(thrown, 'expected the statement to be rejected').toBeDefined();
	expect(sqliteErrorCode(thrown), errorText(thrown)).toBe(code);
	if (detail) expect(errorText(thrown)).toContain(detail);
}

export const CHECK = 'SQLITE_CONSTRAINT_CHECK';
export const UNIQUE = 'SQLITE_CONSTRAINT_UNIQUE';
export const NOT_NULL = 'SQLITE_CONSTRAINT_NOTNULL';
export const FOREIGN_KEY = 'SQLITE_CONSTRAINT_FOREIGNKEY';
export const TRIGGER = 'SQLITE_CONSTRAINT_TRIGGER';
