// What every auth function needs: the database, the config, a clock and the login gate. Built once
// at server start (startApp, called from the SvelteKit `init` hook) and read through
// getAuthContext() by route actions. Tests build their own with createAuthContext().

import {
	DEFAULT_MIGRATIONS_FOLDER,
	migrateDatabase,
	openDatabase,
	type AppDatabase
} from '../db/client';
import { databasePath } from '../db/path';
import { loadConfig, type Argon2Params, type AuthConfig } from './config';
import { dummyHash } from './password';
import { createLoginGate, type LoginGate } from './rate-limit';

/** The database handle or a transaction handle: both offer select, insert and update. */
export type Db = Pick<AppDatabase, 'select' | 'insert' | 'update'>;

export interface AuthContext {
	db: AppDatabase;
	config: AuthConfig;
	/** The clock. Injected so tests can move time. */
	now: () => Date;
	/** Serialises the login steps that cost a hash or a code check (see rate-limit.ts). */
	gate: LoginGate;
}

export function createAuthContext(parts: {
	db: AppDatabase;
	config: AuthConfig;
	now?: () => Date;
	gate?: LoginGate;
}): AuthContext {
	return {
		db: parts.db,
		config: parts.config,
		now: parts.now ?? (() => new Date()),
		gate: parts.gate ?? createLoginGate()
	};
}

export interface StartOptions {
	production: boolean;
	migrationsFolder?: string;
	argon2?: Argon2Params;
}

/**
 * Starts the app: validates the configuration (a bad APP_SECRET throws), opens the database,
 * applies pending migrations (a failing migration throws) and warms the dummy hash. Throwing
 * from the `init` hook stops the server instead of serving without auth.
 */
export async function startApp(
	env: Record<string, string | undefined>,
	options: StartOptions
): Promise<AuthContext> {
	const config = loadConfig(env, { production: options.production, argon2: options.argon2 });
	const db = openDatabase(databasePath(env));
	try {
		migrateDatabase(db, options.migrationsFolder ?? DEFAULT_MIGRATIONS_FOLDER);
		await dummyHash(config.argon2);
	} catch (error) {
		db.$client.close();
		throw error;
	}
	return createAuthContext({ db, config });
}

let current: AuthContext | undefined;

/** Set by the init hook after startApp; tests set their own. */
export function setAuthContext(context: AuthContext | undefined): void {
	current = context;
}

/** The context of the running app. Throws when init has not run: never serve without it. */
export function getAuthContext(): AuthContext {
	if (!current) throw new Error('The auth context is not initialised (init hook did not run)');
	return current;
}
