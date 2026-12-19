import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { session } from '../../src/lib/server/db/schema';
import {
	ACTIVE_ABSOLUTE_MS,
	ACTIVE_IDLE_MS,
	clearedCookieOptions,
	deviceLabel,
	hashToken,
	isExpired,
	issueSession,
	LAST_SEEN_THROTTLE_MS,
	listSessions,
	newToken,
	PENDING_LIFETIME_MS,
	resolveSession,
	revokeByToken,
	revokeOthersFor,
	revokeSessionFor,
	rotateSession,
	SESSION_COOKIE_NAME,
	sessionCookieOptions
} from '../../src/lib/server/auth/session';
import {
	ANDROID_CHROME,
	auditRows,
	createTestAuth,
	DAY,
	levelOf,
	MINUTE,
	seedUser,
	type TestAuth
} from '../helpers/auth';

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth();
});
afterEach(() => a.close());

/** Issues a session for the user and returns its token. */
function login(userId: string, state: 'pending' | 'active' = 'active'): string {
	return issueSession(a.ctx.db, a.clock(), { userId, state, deviceLabel: 'Test' }).token;
}

describe('tokens and cookie options', () => {
	it('is a random 256-bit token, base64url, different every time', () => {
		const token = newToken();
		expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(Buffer.from(token, 'base64url')).toHaveLength(32);
		expect(newToken()).not.toBe(token);
	});

	it('is stored as a SHA-256 hash: 64 lower-case hex characters', () => {
		const hash = hashToken('some-token');
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
		expect(hashToken('some-token')).toBe(hash);
		expect(hashToken('some-token-2')).not.toBe(hash);
	});

	it('uses the __Host- cookie with HttpOnly, Secure (explicit), SameSite=Lax, Path=/ and no Domain', () => {
		expect(SESSION_COOKIE_NAME).toBe('__Host-session');
		const options = sessionCookieOptions(3600);
		expect(options).toEqual({
			path: '/',
			httpOnly: true,
			secure: true,
			sameSite: 'lax',
			maxAge: 3600
		});
		expect(options).not.toHaveProperty('domain');
		expect(clearedCookieOptions()).toMatchObject({ maxAge: 0, secure: true, httpOnly: true });
	});
});

describe('what the database stores', () => {
	it('holds the hash only: the plaintext token appears in no table and no audit entry', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id);

		const row = a.ctx.db.select().from(session).where(eq(session.userId, user.id)).get()!;
		expect(row.tokenHash).toBe(hashToken(token));
		expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);

		// every table, every column, as text
		const tables = a.t.sqlite
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
			.all() as Array<{ name: string }>;
		for (const { name } of tables) {
			const rows = JSON.stringify(a.t.sqlite.prepare(`SELECT * FROM "${name}"`).all());
			expect(rows, name).not.toContain(token);
		}
	});

	it('stores a coarse device label from the user agent, never the user agent itself', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const issued = issueSession(a.ctx.db, a.clock(), {
			userId: user.id,
			state: 'active',
			deviceLabel: deviceLabel(ANDROID_CHROME)
		});
		const row = a.ctx.db.select().from(session).where(eq(session.id, issued.sessionId)).get()!;
		expect(row.deviceLabel).toBe('Chrome op Android');
		expect(JSON.stringify(row)).not.toContain('Mozilla');
	});
});

describe('session levels', () => {
	it('is anonymous without a token, with a malformed token and with an unknown token', async () => {
		expect(levelOf(a.ctx, undefined)).toBe('anonymous');
		expect(levelOf(a.ctx, '')).toBe('anonymous');
		expect(levelOf(a.ctx, 'short')).toBe('anonymous');
		expect(levelOf(a.ctx, "'; DROP TABLE session; --")).toBe('anonymous');
		expect(levelOf(a.ctx, newToken())).toBe('anonymous');
	});

	it('is pending for a password-only session of a user with TOTP', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const resolved = resolveSession(a.ctx, login(user.id, 'pending'));
		expect(resolved.level).toBe('pending');
		expect(resolved.user).toMatchObject({ id: user.id, totpEnabled: true });
	});

	it('is enrol for a user without TOTP, whatever the session state', async () => {
		const { user } = await seedUser(a.ctx);
		expect(levelOf(a.ctx, login(user.id, 'pending'))).toBe('enrol');
		expect(levelOf(a.ctx, login(user.id, 'active'))).toBe('enrol');
	});

	it('is full only for an active session of a user with TOTP', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		expect(levelOf(a.ctx, login(user.id, 'active'))).toBe('full');
	});

	it('is anonymous when the user was soft deleted', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id);
		a.t.sqlite.prepare('UPDATE "user" SET deleted_at = ? WHERE id = ?').run(a.clock.iso(), user.id);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});
});

describe('expiry (injected clock)', () => {
	it('rejects an active session idle for more than 30 days, accepts one idle for less', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id);
		a.clock.advance(ACTIVE_IDLE_MS - MINUTE);
		expect(levelOf(a.ctx, token)).toBe('full');
		// that request moved last_seen_at; a further 30 days + 1 minute of silence ends it
		a.clock.advance(ACTIVE_IDLE_MS + MINUTE);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});

	it('rejects a session older than 90 days even when it was used a minute ago', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id);
		for (let day = 20; day < 90; day += 20) {
			a.clock.advance(20 * DAY);
			expect(levelOf(a.ctx, token), `day ${day}`).toBe('full');
		}
		a.clock.set(
			new Date(Date.parse('2026-09-12T10:00:00.000Z') + ACTIVE_ABSOLUTE_MS - MINUTE).toISOString()
		);
		expect(levelOf(a.ctx, token)).toBe('full');
		a.clock.advance(2 * MINUTE);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});

	it('rejects a pending session after 15 minutes', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id, 'pending');
		a.clock.advance(PENDING_LIFETIME_MS - MINUTE);
		expect(levelOf(a.ctx, token)).toBe('pending');
		a.clock.advance(2 * MINUTE);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});

	it('rejects a revoked session immediately', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id);
		expect(levelOf(a.ctx, token)).toBe('full');
		expect(revokeByToken(a.ctx.db, a.clock(), token)).toBeDefined();
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});

	it('keeps expired and revoked rows: nothing is physically deleted', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const expired = login(user.id);
		const revoked = login(user.id);
		revokeByToken(a.ctx.db, a.clock(), revoked);
		a.clock.advance(100 * DAY);
		expect(levelOf(a.ctx, expired)).toBe('anonymous');
		const rows = a.ctx.db.select().from(session).where(eq(session.userId, user.id)).all();
		expect(rows).toHaveLength(2);
		expect(rows.filter((row) => row.deletedAt !== null)).toHaveLength(1);
	});

	it('isExpired is a pure comparison', () => {
		const row = {
			state: 'active',
			absoluteExpiresAt: '2026-12-01T00:00:00.000Z',
			lastSeenAt: '2026-11-01T00:00:00.000Z'
		};
		expect(isExpired(row, new Date('2026-11-30T00:00:00Z'))).toBe(false);
		expect(isExpired(row, new Date('2026-12-01T00:00:00Z'))).toBe(true);
		expect(isExpired(row, new Date('2026-12-03T00:00:00Z'))).toBe(true);
		// idle: 31 days after last_seen_at
		expect(
			isExpired(
				{ ...row, absoluteExpiresAt: '2027-01-01T00:00:00.000Z' },
				new Date('2026-12-02T00:00:00Z')
			)
		).toBe(true);
	});
});

describe('last_seen_at is throttled to once per 5 minutes', () => {
	it('does not write on every request, and writes after the interval', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const token = login(user.id);
		const lastSeen = () =>
			a.ctx.db
				.select()
				.from(session)
				.where(eq(session.tokenHash, hashToken(token)))
				.get()!.lastSeenAt;
		const first = lastSeen();

		a.clock.advance(LAST_SEEN_THROTTLE_MS - 1000);
		resolveSession(a.ctx, token);
		expect(lastSeen()).toBe(first);

		a.clock.advance(2000);
		resolveSession(a.ctx, token);
		expect(lastSeen()).toBe(a.clock.iso());
	});
});

describe('session fixation', () => {
	it('does not adopt a client-supplied token: rotation issues a new one and the old one dies', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const planted = newToken();
		const rotated = rotateSession(a.ctx, {
			presentedToken: planted,
			userId: user.id,
			state: 'pending',
			deviceLabel: null
		});
		expect(rotated.token).not.toBe(planted);
		expect(levelOf(a.ctx, planted)).toBe('anonymous');
		expect(levelOf(a.ctx, rotated.token)).toBe('pending');
		// the planted value was never stored, not even as a hash
		expect(
			a.ctx.db
				.select()
				.from(session)
				.where(eq(session.tokenHash, hashToken(planted)))
				.all()
		).toEqual([]);
	});

	it('revokes the presented session when rotating, in the same transaction', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const before = login(user.id, 'pending');
		const after = rotateSession(a.ctx, {
			presentedToken: before,
			userId: user.id,
			state: 'active',
			deviceLabel: null
		});
		expect(after.token).not.toBe(before);
		expect(levelOf(a.ctx, before)).toBe('anonymous');
		expect(levelOf(a.ctx, after.token)).toBe('full');
	});

	it('rolls the revocation back when the work inside the transaction fails', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const before = login(user.id);
		expect(() =>
			rotateSession(a.ctx, {
				presentedToken: before,
				userId: user.id,
				state: 'active',
				deviceLabel: null,
				inside: () => {
					throw new Error('boom');
				}
			})
		).toThrow('boom');
		expect(levelOf(a.ctx, before)).toBe('full');
	});
});

describe('listing and revoking sessions', () => {
	it('lists only the caller’s live active sessions', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const other = await seedUser(a.ctx, { totp: true });
		const mine = login(owner.user.id);
		login(owner.user.id, 'pending'); // pending is not listed
		const revoked = login(owner.user.id);
		revokeByToken(a.ctx.db, a.clock(), revoked);
		login(other.user.id);

		const list = listSessions(a.ctx, owner.user.id);
		expect(list).toHaveLength(1);
		expect(list[0].id).toBe(resolveSession(a.ctx, mine).session!.id);
	});

	it('leaves expired sessions out of the list', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		login(user.id);
		a.clock.advance(ACTIVE_IDLE_MS + DAY);
		expect(listSessions(a.ctx, user.id)).toEqual([]);
	});

	it('revokes one of the caller’s sessions, audits it, and the cookie stops working', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const keep = login(user.id);
		const drop = login(user.id);
		const dropId = resolveSession(a.ctx, drop).session!.id;

		expect(revokeSessionFor(a.ctx, { userId: user.id, sessionId: dropId, ipHash: null })).toBe(
			true
		);
		expect(levelOf(a.ctx, drop)).toBe('anonymous');
		expect(levelOf(a.ctx, keep)).toBe('full');
		const rows = auditRows(a.ctx, 'auth.session.revoked');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ userId: user.id, entity: 'session', entityId: dropId });
	});

	it('cannot revoke another user’s session: nothing changes and nothing is audited', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const stranger = await seedUser(a.ctx, { totp: true });
		const victim = login(owner.user.id);
		const victimId = resolveSession(a.ctx, victim).session!.id;

		expect(
			revokeSessionFor(a.ctx, { userId: stranger.user.id, sessionId: victimId, ipHash: null })
		).toBe(false);
		expect(levelOf(a.ctx, victim)).toBe('full');
		expect(auditRows(a.ctx, 'auth.session.revoked')).toEqual([]);
	});

	it('revokes every other session in one audited step, keeping the current one', async () => {
		const { user } = await seedUser(a.ctx, { totp: true });
		const current = login(user.id);
		const second = login(user.id);
		const third = login(user.id);
		const currentId = resolveSession(a.ctx, current).session!.id;

		expect(
			revokeOthersFor(a.ctx, { userId: user.id, keepSessionId: currentId, ipHash: null })
		).toBe(2);
		expect(levelOf(a.ctx, current)).toBe('full');
		expect(levelOf(a.ctx, second)).toBe('anonymous');
		expect(levelOf(a.ctx, third)).toBe('anonymous');
		const rows = auditRows(a.ctx, 'auth.session.revoked');
		expect(rows).toHaveLength(1);
		expect(JSON.parse(rows[0].detailJson!)).toEqual({ scope: 'others', count: 2 });

		// nothing left to revoke: no second audit row
		expect(
			revokeOthersFor(a.ctx, { userId: user.id, keepSessionId: currentId, ipHash: null })
		).toBe(0);
		expect(auditRows(a.ctx, 'auth.session.revoked')).toHaveLength(1);
	});
});

describe('deviceLabel', () => {
	it.each([
		[ANDROID_CHROME, 'Chrome op Android'],
		[
			'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
			'Safari op iOS'
		],
		[
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
			'Firefox op Windows'
		],
		[
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
			'Edge op Windows'
		],
		['curl/8.0', 'Onbekend apparaat'],
		[null, 'Onbekend apparaat']
	])('turns %j into %j', (userAgent, expected) => {
		expect(deviceLabel(userAgent)).toBe(expected);
	});
});
