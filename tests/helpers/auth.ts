// Helpers for the auth tests: a cheap argon2 cost, a test config with a known secret, a fake
// clock, and a migrated in-memory database with seeded users.

import { and, eq, isNull } from 'drizzle-orm';
import { loadConfig, type Argon2Params, type AuthConfig } from '../../src/lib/server/auth/config';
import { auditLog, session } from '../../src/lib/server/db/schema';
import type { ClientInfo } from '../../src/lib/server/auth/client-info';
import { createAuthContext, type AuthContext } from '../../src/lib/server/auth/context';
import { resolveSession, type ResolvedSession } from '../../src/lib/server/auth/session';
import { totpCode } from '../../src/lib/server/auth/totp';
import { CHEAP_ARGON2 } from './seed-user';
import { createTestDb, type TestDb } from './test-db';

export { CHEAP_ARGON2, DEFAULT_PASSWORD, seedUser, type SeededUser } from './seed-user';

export const TEST_SECRET = 'test-secret-for-the-auth-tests-0123456789abcdef';

export function testConfig(
	options: { production?: boolean; secret?: string; argon2?: Argon2Params } = {}
): AuthConfig {
	return loadConfig(
		{ APP_SECRET: options.secret ?? TEST_SECRET },
		{ production: options.production ?? false, argon2: options.argon2 ?? CHEAP_ARGON2 }
	);
}

/** A clock the test moves by hand. */
export interface FakeClock {
	(): Date;
	set(iso: string): void;
	advance(ms: number): void;
	iso(): string;
}

export function fakeClock(start = '2026-09-12T10:00:00.000Z'): FakeClock {
	let current = new Date(start).getTime();
	const clock = (() => new Date(current)) as FakeClock;
	clock.set = (iso) => {
		current = new Date(iso).getTime();
	};
	clock.advance = (ms) => {
		current += ms;
	};
	clock.iso = () => new Date(current).toISOString();
	return clock;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// ---- database-backed helpers ----------------------------------------------------------------

export interface TestAuth {
	ctx: AuthContext;
	clock: FakeClock;
	t: TestDb;
	close(): void;
}

/** A migrated in-memory database, a config with the cheap argon2 cost and a movable clock. */
export function createTestAuth(options: { start?: string } = {}): TestAuth {
	const t = createTestDb();
	const clock = fakeClock(options.start);
	const ctx = createAuthContext({ db: t.db, config: testConfig(), now: clock });
	return { ctx, clock, t, close: () => t.close() };
}

export const ANDROID_CHROME =
	'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

export function client(ip = '203.0.113.10', userAgent: string | null = ANDROID_CHROME): ClientInfo {
	return { ip, userAgent };
}

/** The code an authenticator shows right now on the test clock. */
export function currentCode(secret: string, clock: FakeClock, offsetSteps = 0): string {
	return totpCode(secret, clock().getTime() + offsetSteps * 30_000);
}

/** Resolves a token on the test context. */
export function levelOf(ctx: AuthContext, token: string | undefined): ResolvedSession['level'] {
	return resolveSession(ctx, token).level;
}

export function liveSessionCount(ctx: AuthContext, userId: string): number {
	return ctx.db
		.select({ id: session.id })
		.from(session)
		.where(and(eq(session.userId, userId), isNull(session.deletedAt)))
		.all().length;
}

/** Every audit_log row, oldest first, optionally only one action. */
export function auditRows(ctx: AuthContext, action?: string) {
	const rows = ctx.db.select().from(auditLog).orderBy(auditLog.createdAt, auditLog.id).all();
	return action ? rows.filter((row) => row.action === action) : rows;
}
