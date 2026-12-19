import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/lib/server/auth/config';
import {
	getAuthContext,
	setAuthContext,
	startApp,
	type AuthContext
} from '../../src/lib/server/auth/context';
import { CHEAP_ARGON2, TEST_SECRET } from '../helpers/auth';
import { MIGRATIONS_FOLDER } from '../helpers/test-db';

let dir: string;
let started: AuthContext[];
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'knhb-start-'));
	started = [];
	setAuthContext(undefined);
});
afterEach(() => {
	for (const ctx of started) if (ctx.db.$client.open) ctx.db.$client.close();
	setAuthContext(undefined);
	rmSync(dir, { recursive: true, force: true });
});

const start = async (
	env: Record<string, string | undefined>,
	options: { production: boolean; migrationsFolder?: string }
) => {
	const ctx = await startApp(env, { ...options, argon2: CHEAP_ARGON2 });
	started.push(ctx);
	return ctx;
};

function tableNames(file: string): string[] {
	const sqlite = new Database(file, { readonly: true });
	try {
		return (
			sqlite
				.prepare(
					"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%drizzle%'"
				)
				.all() as { name: string }[]
		).map((row) => row.name);
	} finally {
		sqlite.close();
	}
}

describe('startApp: APP_SECRET', () => {
	const file = () => join(dir, 'app.db');

	it.each([
		['missing', undefined],
		['empty', ''],
		['blank', '   '],
		['the placeholder', 'change-me'],
		['the placeholder in other case', 'Change-Me'],
		['too short', 'a'.repeat(31)]
	])('refuses to start in production when APP_SECRET is %s', async (_name, secret) => {
		await expect(
			start({ APP_SECRET: secret, DATABASE_PATH: file() }, { production: true })
		).rejects.toThrow(ConfigError);
		// nothing was opened or created
		expect(() => tableNames(file())).toThrow();
	});

	it('also needs an APP_SECRET in development, but accepts a short one there', async () => {
		await expect(start({ DATABASE_PATH: file() }, { production: false })).rejects.toThrow(
			ConfigError
		);
		const ctx = await start({ APP_SECRET: 'dev', DATABASE_PATH: file() }, { production: false });
		expect(ctx.config.production).toBe(false);
	});

	it('names the problem without printing the secret', async () => {
		const secret = 'too-short-secret-value';
		const error = await start(
			{ APP_SECRET: secret, DATABASE_PATH: file() },
			{ production: true }
		).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ConfigError);
		const message = (error as Error).message;
		expect(message).toMatch(/APP_SECRET/);
		expect(message).not.toContain(secret);
	});
});

describe('startApp: migrations', () => {
	it('applies the pending migrations from the migrations folder at start, once', async () => {
		const file = join(dir, 'app.db');
		const env = { APP_SECRET: TEST_SECRET, DATABASE_PATH: file };

		const first = await start(env, { production: true, migrationsFolder: MIGRATIONS_FOLDER });
		const tables = tableNames(file);
		expect(tables).toEqual(
			expect.arrayContaining(['user', 'session', 'recovery_code', 'audit_log', 'match'])
		);
		first.db.$client.close();

		// a second start finds nothing to do and keeps the data
		const second = await start(env, { production: true, migrationsFolder: MIGRATIONS_FOLDER });
		expect(tableNames(file).sort()).toEqual(tables.sort());
		expect(second.db.$client.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(second.db.$client.pragma('journal_mode', { simple: true })).toBe('wal');
	});

	it('uses ./drizzle (the production image layout) when no folder is given', async () => {
		const file = join(dir, 'default-folder.db');
		const ctx = await start({ APP_SECRET: TEST_SECRET, DATABASE_PATH: file }, { production: true });
		expect(tableNames(file)).toContain('user');
		expect(ctx.config.production).toBe(true);
	});

	it('throws when a migration fails, so the server does not start, and leaves the file closed', async () => {
		const bad = join(dir, 'bad-migrations');
		mkdirSync(join(bad, 'meta'), { recursive: true });
		writeFileSync(join(bad, '0000_bad.sql'), 'CREATE TABLE broken (;\n');
		writeFileSync(
			join(bad, 'meta', '_journal.json'),
			JSON.stringify({
				version: '7',
				dialect: 'sqlite',
				entries: [{ idx: 0, version: '6', when: 1, tag: '0000_bad', breakpoints: true }]
			})
		);
		const file = join(dir, 'bad.db');
		await expect(
			start(
				{ APP_SECRET: TEST_SECRET, DATABASE_PATH: file },
				{ production: true, migrationsFolder: bad }
			)
		).rejects.toThrow();
		expect(started).toEqual([]);
		// the file can be removed (not held open) and holds no app tables
		expect(tableNames(file).filter((name) => name === 'user')).toEqual([]);
	});
});

describe('the auth context holder', () => {
	it('throws when init has not run: the app never serves without a context', () => {
		expect(() => getAuthContext()).toThrow(/not initialised/);
	});

	it('returns what init stored', async () => {
		const ctx = await start(
			{ APP_SECRET: TEST_SECRET, DATABASE_PATH: join(dir, 'ctx.db') },
			{ production: true }
		);
		setAuthContext(ctx);
		expect(getAuthContext()).toBe(ctx);
	});
});
