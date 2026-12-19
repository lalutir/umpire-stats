// Server-side sessions. The cookie holds a random 256-bit token; the database holds only its
// SHA-256 hash, so a copy of the database cannot be used to log in. Nothing is physically deleted:
// revoking sets deleted_at, and expiry is a comparison with the clock at request time.
//
// Levels (what a request is allowed to do), from the row and the user:
//   anonymous  no usable session
//   pending    password accepted, TOTP code still needed (lives 15 minutes)
//   enrol      password accepted, TOTP not set up yet: only /setup/totp and /logout
//   full       password and TOTP done: the app

import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { nl } from '../../i18n/nl';
import { uuidv7 } from '../../uuid';
import { session, user } from '../db/schema';
import type { SessionState } from '../../enums';
import { AUDIT_ACTIONS, writeAudit } from './audit';
import type { AuthContext, Db } from './context';

/** The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain. */
export const SESSION_COOKIE_NAME = '__Host-session';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A password-only session: long enough to find the authenticator, short enough to be harmless. */
export const PENDING_LIFETIME_MS = 15 * MINUTE;
export const ACTIVE_IDLE_MS = 30 * DAY;
export const ACTIVE_ABSOLUTE_MS = 90 * DAY;
/** last_seen_at is written at most this often, so a page load is not always a write. */
export const LAST_SEEN_THROTTLE_MS = 5 * MINUTE;

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export type SessionLevel = 'anonymous' | 'pending' | 'enrol' | 'full';

/** A fresh 256-bit token, base64url (43 characters). */
export function newToken(): string {
	return randomBytes(32).toString('base64url');
}

/** What the database stores: hex SHA-256 of the token. */
export function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export interface SessionInfo {
	id: string;
	userId: string;
	state: SessionState;
	createdAt: string;
	lastSeenAt: string;
	absoluteExpiresAt: string;
	deviceLabel: string | null;
}

export interface SessionUser {
	id: string;
	email: string;
	totpEnabled: boolean;
}

export type ResolvedSession =
	| { level: 'anonymous'; session: null; user: null }
	| { level: Exclude<SessionLevel, 'anonymous'>; session: SessionInfo; user: SessionUser };

const ANONYMOUS: ResolvedSession = { level: 'anonymous', session: null, user: null };

type SessionRow = typeof session.$inferSelect;

/** True when the session may no longer be used at `now`. Pure. */
export function isExpired(
	row: Pick<SessionRow, 'state' | 'absoluteExpiresAt' | 'lastSeenAt'>,
	now: Date
): boolean {
	const time = now.getTime();
	if (time >= Date.parse(row.absoluteExpiresAt)) return true;
	if (row.state === 'active' && time - Date.parse(row.lastSeenAt) > ACTIVE_IDLE_MS) return true;
	return false;
}

/**
 * Looks the token up and decides what it may do. Revoked and expired sessions, deleted users and
 * malformed tokens all come back as anonymous. Touches last_seen_at at most every 5 minutes.
 */
export function resolveSession(ctx: AuthContext, token: string | undefined): ResolvedSession {
	if (!token || !TOKEN_SHAPE.test(token)) return ANONYMOUS;
	const found = ctx.db
		.select({ session, user })
		.from(session)
		.innerJoin(user, eq(user.id, session.userId))
		.where(
			and(
				eq(session.tokenHash, hashToken(token)),
				isNull(session.deletedAt),
				isNull(user.deletedAt)
			)
		)
		.get();
	if (!found) return ANONYMOUS;

	const now = ctx.now();
	if (isExpired(found.session, now)) return ANONYMOUS;

	const totpEnabled = found.user.totpEnabled === 1;
	let level: ResolvedSession['level'];
	if (!totpEnabled) level = 'enrol';
	else level = found.session.state === 'active' ? 'full' : 'pending';

	if (now.getTime() - Date.parse(found.session.lastSeenAt) >= LAST_SEEN_THROTTLE_MS) {
		const at = now.toISOString();
		ctx.db
			.update(session)
			.set({ lastSeenAt: at, updatedAt: at })
			.where(eq(session.id, found.session.id))
			.run();
		found.session.lastSeenAt = at;
	}

	return {
		level,
		session: {
			id: found.session.id,
			userId: found.session.userId,
			state: found.session.state as SessionState,
			createdAt: found.session.createdAt,
			lastSeenAt: found.session.lastSeenAt,
			absoluteExpiresAt: found.session.absoluteExpiresAt,
			deviceLabel: found.session.deviceLabel
		},
		user: { id: found.user.id, email: found.user.email, totpEnabled }
	};
}

export interface IssuedSession {
	token: string;
	sessionId: string;
	state: SessionState;
	/** Seconds until the cookie should expire (the session's absolute lifetime). */
	maxAgeSeconds: number;
}

/** Inserts a session row for `userId` and returns the plaintext token (shown to the client once). */
export function issueSession(
	db: Db,
	now: Date,
	input: { userId: string; state: SessionState; deviceLabel: string | null }
): IssuedSession {
	const token = newToken();
	const lifetime = input.state === 'active' ? ACTIVE_ABSOLUTE_MS : PENDING_LIFETIME_MS;
	const at = now.toISOString();
	const id = uuidv7(now.getTime());
	db.insert(session)
		.values({
			id,
			createdAt: at,
			updatedAt: at,
			userId: input.userId,
			tokenHash: hashToken(token),
			state: input.state,
			absoluteExpiresAt: new Date(now.getTime() + lifetime).toISOString(),
			lastSeenAt: at,
			deviceLabel: input.deviceLabel
		})
		.run();
	return { token, sessionId: id, state: input.state, maxAgeSeconds: Math.floor(lifetime / 1000) };
}

/** Soft-deletes the live session behind `token`. Returns its row, or undefined if none was live. */
export function revokeByToken(
	db: Db,
	now: Date,
	token: string | undefined
): SessionRow | undefined {
	if (!token || !TOKEN_SHAPE.test(token)) return undefined;
	const at = now.toISOString();
	return db
		.update(session)
		.set({ deletedAt: at, updatedAt: at })
		.where(and(eq(session.tokenHash, hashToken(token)), isNull(session.deletedAt)))
		.returning()
		.get();
}

/**
 * Session fixation defence: in one immediate transaction the presented session (if any) is revoked
 * and a new one is issued with a new token. The client-supplied token is never adopted, and it
 * stops working. `inside` runs in the same transaction, for the writes that must commit with it.
 */
export function rotateSession(
	ctx: AuthContext,
	input: {
		presentedToken: string | undefined;
		userId: string;
		state: SessionState;
		deviceLabel: string | null;
		inside?: (tx: Db, issued: IssuedSession) => void;
	}
): IssuedSession {
	return ctx.db.transaction(
		(tx) => {
			const now = ctx.now();
			revokeByToken(tx, now, input.presentedToken);
			const issued = issueSession(tx, now, input);
			input.inside?.(tx, issued);
			return issued;
		},
		{ behavior: 'immediate' }
	);
}

export interface CookieOptions {
	path: '/';
	httpOnly: true;
	/** Set explicitly: SvelteKit would otherwise drop it on http://localhost. */
	secure: true;
	sameSite: 'lax';
	maxAge: number;
}

/**
 * The only way the session cookie is written. Fixed name, path and flags, and never a Domain
 * attribute; no request value goes into any of them.
 */
export function sessionCookieOptions(maxAgeSeconds: number): CookieOptions {
	return { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: maxAgeSeconds };
}

/** Cookie options that remove the cookie. */
export function clearedCookieOptions(): CookieOptions {
	return sessionCookieOptions(0);
}

/** Sends the cookie for a freshly issued session. */
export function setSessionCookie(
	cookies: Pick<Cookies, 'set'>,
	issued: Pick<IssuedSession, 'token' | 'maxAgeSeconds'>
): void {
	cookies.set(SESSION_COOKIE_NAME, issued.token, sessionCookieOptions(issued.maxAgeSeconds));
}

/** Tells the browser to drop the session cookie. */
export function clearSessionCookie(cookies: Pick<Cookies, 'set'>): void {
	cookies.set(SESSION_COOKIE_NAME, '', clearedCookieOptions());
}

export interface SessionListItem {
	id: string;
	createdAt: string;
	lastSeenAt: string;
	deviceLabel: string | null;
}

/** The user's live (not revoked, not expired) active sessions, newest first. */
export function listSessions(ctx: AuthContext, userId: string): SessionListItem[] {
	const now = ctx.now();
	return ctx.db
		.select()
		.from(session)
		.where(and(eq(session.userId, userId), isNull(session.deletedAt), eq(session.state, 'active')))
		.orderBy(desc(session.lastSeenAt), desc(session.id))
		.all()
		.filter((row) => !isExpired(row, now))
		.map((row) => ({
			id: row.id,
			createdAt: row.createdAt,
			lastSeenAt: row.lastSeenAt,
			deviceLabel: row.deviceLabel
		}));
}

/** Revokes one session of this user. The user id is in the WHERE clause, so another user's id is a no-op. */
export function revokeSession(db: Db, now: Date, userId: string, sessionId: string): boolean {
	const at = now.toISOString();
	const result = db
		.update(session)
		.set({ deletedAt: at, updatedAt: at })
		.where(and(eq(session.id, sessionId), eq(session.userId, userId), isNull(session.deletedAt)))
		.run();
	return result.changes === 1;
}

/** Revokes every other live session of this user. Returns how many. */
export function revokeOthers(db: Db, now: Date, userId: string, keepSessionId: string): number {
	const at = now.toISOString();
	return db
		.update(session)
		.set({ deletedAt: at, updatedAt: at })
		.where(
			and(eq(session.userId, userId), ne(session.id, keepSessionId), isNull(session.deletedAt))
		)
		.run().changes;
}

/** revokeSession plus its audit row, in one transaction. False (and no row) when nothing was revoked. */
export function revokeSessionFor(
	ctx: AuthContext,
	input: { userId: string; sessionId: string; ipHash: string | null }
): boolean {
	return ctx.db.transaction(
		(tx) => {
			const now = ctx.now();
			if (!revokeSession(tx, now, input.userId, input.sessionId)) return false;
			writeAudit(tx, now, {
				action: AUDIT_ACTIONS.sessionRevoked,
				userId: input.userId,
				entity: 'session',
				entityId: input.sessionId,
				ipHash: input.ipHash,
				detail: { scope: 'one' }
			});
			return true;
		},
		{ behavior: 'immediate' }
	);
}

/** revokeOthers plus one audit row, in one transaction. Returns how many sessions were revoked. */
export function revokeOthersFor(
	ctx: AuthContext,
	input: { userId: string; keepSessionId: string; ipHash: string | null }
): number {
	return ctx.db.transaction(
		(tx) => {
			const now = ctx.now();
			const count = revokeOthers(tx, now, input.userId, input.keepSessionId);
			if (count > 0) {
				writeAudit(tx, now, {
					action: AUDIT_ACTIONS.sessionRevoked,
					userId: input.userId,
					entity: 'session',
					ipHash: input.ipHash,
					detail: { scope: 'others', count }
				});
			}
			return count;
		},
		{ behavior: 'immediate' }
	);
}

// First match wins, so the order matters: Edge, Opera and Samsung Internet also say "Chrome", and
// Chrome also says "Safari".
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
	[/SamsungBrowser/i, 'Samsung Internet'],
	[/Edg(e|A|iOS)?\//i, 'Edge'],
	[/OPR\/|Opera/i, 'Opera'],
	[/Firefox|FxiOS/i, 'Firefox'],
	[/Chrome|CriOS|Chromium/i, 'Chrome'],
	[/Safari/i, 'Safari']
];
// Android and iPhone user agents also say "Linux" and "Mac OS X".
const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
	[/Android/i, 'Android'],
	[/iPhone|iPad|iPod/i, 'iOS'],
	[/Windows/i, 'Windows'],
	[/Mac OS X|Macintosh/i, 'macOS'],
	[/Linux|X11/i, 'Linux']
];

function firstMatch(table: ReadonlyArray<readonly [RegExp, string]>, text: string): string | null {
	return table.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

/**
 * A coarse label for the session list, such as "Chrome op Android". The raw user agent is never
 * stored: it is long, and fingerprint-like.
 */
export function deviceLabel(userAgent: string | null | undefined): string {
	const ua = userAgent ?? '';
	const browser = firstMatch(BROWSERS, ua);
	const system = firstMatch(SYSTEMS, ua);
	if (browser && system) return `${browser} ${nl.settings.deviceOn} ${system}`;
	return browser ?? system ?? nl.settings.deviceUnknown;
}
