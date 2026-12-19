// Login rate limiting with exponential backoff, per account and per IP address.
//
// No separate throttle table: the counters are derived from the append-only audit_log, which the
// login flows already write. Failures are real guesses (LOCKOUT_FAILURE_ACTIONS); refusals are not
// counted, so hammering a locked account does not extend the lock, and the delay expires on its own.
//
//   n failures in the window  ->  after the 5th, locked until
//   last failure + min(15 min, 30 s * 2^(n - 5))
//
// The account counter is the failures since the last successful login (at most 24 hours back).
// The IP counter is the failures from one IP address (any account) in the last 15 minutes.
//
// Known limit (ADR 0003): the first attempt after a lock ends is a real guess. If it fails it counts,
// n is still above 5, and the lock is renewed for up to 15 minutes. Anyone who knows the email and
// sends one wrong password per second, from any address, therefore keeps the account locked for as
// long as they keep at it. That is a denial of service for the owner, not a way in: a 12+ character
// password and the mandatory TOTP code stand behind the limit. It ends by itself 15 minutes after
// the last guess. tests/integration/rate-limit.test.ts pins this; do not "fix" it by counting
// refusals or by waving a correct password through during a lock, which would weaken the limit.
//
// The check, the verify and the recording of a failure run inside one serial gate, so a burst of
// parallel guesses cannot all pass the check before the first failure is written.

import { and, eq, gt, inArray, max, type SQL } from 'drizzle-orm';
import { auditLog } from '../db/schema';
import { AUDIT_ACTIONS, LOCKOUT_FAILURE_ACTIONS, LOGIN_ENTITY, hashIp, writeAudit } from './audit';
import type { AuthContext } from './context';
import { accountKey } from './users';

export const LOCKOUT_THRESHOLD = 5;
export const LOCKOUT_BASE_MS = 30_000;
export const LOCKOUT_CAP_MS = 15 * 60_000;
/** How far back failures count for the account counter when there was no successful login. */
export const ACCOUNT_WINDOW_MS = 24 * 60 * 60_000;
export const IP_WINDOW_MS = 15 * 60_000;
/** One rate_limited audit row per IP address per this period. */
export const RATE_LIMITED_COALESCE_MS = 60_000;
/** Login attempts allowed to wait behind the one in progress. */
export const DEFAULT_GATE_QUEUE = 8;

export interface LockoutState {
	locked: boolean;
	/** When the lock ends; null if not locked. */
	until: Date | null;
	failures: number;
}

/** Delay after the n-th failure (n >= 5): 30 s, 60 s, 2 min, ... capped at 15 min. */
export function lockoutDelayMs(failures: number): number {
	if (failures < LOCKOUT_THRESHOLD) return 0;
	return Math.min(LOCKOUT_CAP_MS, LOCKOUT_BASE_MS * 2 ** (failures - LOCKOUT_THRESHOLD));
}

/**
 * Pure: given the times (ISO strings) of the failures that count, is a new attempt at `now`
 * refused? Fewer than 5 failures never locks.
 */
export function evaluateLockout(failureTimes: readonly string[], now: Date): LockoutState {
	const failures = failureTimes.length;
	if (failures < LOCKOUT_THRESHOLD) return { locked: false, until: null, failures };
	const last = Math.max(...failureTimes.map((time) => Date.parse(time)));
	const until = new Date(last + lockoutDelayMs(failures));
	return until.getTime() > now.getTime()
		? { locked: true, until, failures }
		: { locked: false, until: null, failures };
}

/** Times of the failed guesses (LOCKOUT_FAILURE_ACTIONS) in `scope` after `since`. */
function failureTimes(ctx: AuthContext, scope: SQL | undefined, since: string): string[] {
	return ctx.db
		.select({ at: auditLog.createdAt })
		.from(auditLog)
		.where(
			and(
				scope,
				inArray(auditLog.action, [...LOCKOUT_FAILURE_ACTIONS]),
				gt(auditLog.createdAt, since)
			)
		)
		.all()
		.map((row) => row.at);
}

function failureTimesForAccount(ctx: AuthContext, accountKey: string, now: Date): string[] {
	const lastSuccess = ctx.db
		.select({ at: max(auditLog.createdAt) })
		.from(auditLog)
		.where(
			and(
				eq(auditLog.entity, LOGIN_ENTITY),
				eq(auditLog.entityId, accountKey),
				eq(auditLog.action, AUDIT_ACTIONS.loginSuccess)
			)
		)
		.get()?.at;
	const windowStart = new Date(now.getTime() - ACCOUNT_WINDOW_MS).toISOString();
	const since = lastSuccess && lastSuccess > windowStart ? lastSuccess : windowStart;
	return failureTimes(
		ctx,
		and(eq(auditLog.entity, LOGIN_ENTITY), eq(auditLog.entityId, accountKey)),
		since
	);
}

function failureTimesForIp(ctx: AuthContext, ipHash: string, now: Date): string[] {
	const since = new Date(now.getTime() - IP_WINDOW_MS).toISOString();
	return failureTimes(ctx, eq(auditLog.ipHash, ipHash), since);
}

/** Is this account, or this IP address, locked out right now? Reads audit_log only. */
export function checkLockout(
	ctx: AuthContext,
	input: { accountKey: string; ipHash: string }
): LockoutState {
	const now = ctx.now();
	const states = [
		evaluateLockout(failureTimesForAccount(ctx, input.accountKey, now), now),
		evaluateLockout(failureTimesForIp(ctx, input.ipHash, now), now)
	];
	const failures = Math.max(...states.map((state) => state.failures));
	const ends = states.flatMap((state) => (state.until ? [state.until.getTime()] : []));
	return ends.length > 0
		? { locked: true, until: new Date(Math.max(...ends)), failures }
		: { locked: false, until: null, failures };
}

/**
 * Writes the auth.login.rate_limited row for a refused attempt, at most one per IP address per
 * 60 seconds so an attack cannot grow the table by one row per request. The account key is not
 * part of the coalescing key on purpose: it is a hash of whatever the caller typed, so a locked-out
 * address that varies the email on every request would otherwise get a new row each time, in a
 * log that is never purged. Refusal rows are informational (the lockout is derived from failure
 * rows), so which account the first one names does not matter. Failure rows are never coalesced.
 * Returns whether a row was written.
 */
export function recordRateLimited(
	ctx: AuthContext,
	input: { accountKey: string; ipHash: string; userId: string | null }
): boolean {
	const now = ctx.now();
	const since = new Date(now.getTime() - RATE_LIMITED_COALESCE_MS).toISOString();
	// No `entity` predicate on purpose: only this function writes this action, always with
	// LOGIN_ENTITY, so it adds nothing. With it SQLite picks audit_log_entity_idx and walks every
	// login row ever written (about 30 ms at 100k rows); without it the created_at index leaves
	// only the last minute to look at.
	const recent = ctx.db
		.select({ id: auditLog.id })
		.from(auditLog)
		.where(
			and(
				eq(auditLog.action, AUDIT_ACTIONS.rateLimited),
				eq(auditLog.ipHash, input.ipHash),
				gt(auditLog.createdAt, since)
			)
		)
		.get();
	if (recent) return false;
	writeAudit(ctx.db, now, {
		action: AUDIT_ACTIONS.rateLimited,
		userId: input.userId,
		entity: LOGIN_ENTITY,
		entityId: input.accountKey,
		ipHash: input.ipHash
	});
	return true;
}

export type GateResult<T> = { ok: true; value: T } | { ok: false };

export interface LoginGate {
	/**
	 * Runs `task` after every task started before it has finished. When more than the allowed
	 * number are already waiting, `task` is not run at all and `{ ok: false }` comes back at once.
	 */
	run<T>(task: () => Promise<T>): Promise<GateResult<T>>;
	/** Tasks running or waiting (for tests). */
	readonly size: number;
}

/**
 * A serial in-process gate. It makes check-then-verify-then-record atomic per process, which is
 * what the lockout needs (ADR 0002: one app process), and it bounds how much argon2 work a flood
 * of login requests can queue: past `maxQueue` waiting requests, the rest are refused unworked.
 * The owner's request is refused like any other while the queue is full, so a flood of 10 or more
 * simultaneous login requests is also a denial of service for as long as it lasts (no state is kept).
 */
export function createLoginGate(maxQueue: number = DEFAULT_GATE_QUEUE): LoginGate {
	let tail: Promise<unknown> = Promise.resolve();
	let size = 0;
	return {
		get size() {
			return size;
		},
		async run<T>(task: () => Promise<T>): Promise<GateResult<T>> {
			// `size` counts the running task too, so maxQueue + 1 is the most that is let in.
			if (size > maxQueue) return { ok: false };
			size += 1;
			const previous = tail;
			let release!: () => void;
			tail = new Promise<void>((resolve) => {
				release = resolve;
			});
			try {
				await previous;
				return { ok: true, value: await task() };
			} finally {
				size -= 1;
				release();
			}
		}
	};
}

/**
 * Runs one second-factor style attempt (a TOTP or recovery code check) under the lockout rules:
 * inside the gate, a locked account or IP is refused with a rate_limited row and `verify` is not
 * called; otherwise `verify` runs and, when it returns null, one second_factor_failed row is
 * written. `verify` is synchronous and writes its own success audit rows. Returns the value, or
 * null for every kind of refusal (callers must not distinguish them).
 */
export async function codeAttempt<T>(
	ctx: AuthContext,
	who: { userId: string; email: string; ip: string | null },
	verify: () => T | null
): Promise<T | null> {
	const key = accountKey(ctx.config, who.email);
	const ipHash = hashIp(ctx.config, who.ip);
	const gated = await ctx.gate.run(async () => {
		if (checkLockout(ctx, { accountKey: key, ipHash }).locked) {
			recordRateLimited(ctx, { accountKey: key, ipHash, userId: who.userId });
			return null;
		}
		const value = verify();
		if (value === null) {
			writeAudit(ctx.db, ctx.now(), {
				action: AUDIT_ACTIONS.secondFactorFailed,
				userId: who.userId,
				entity: LOGIN_ENTITY,
				entityId: key,
				ipHash
			});
		}
		return value;
	});
	return gated.ok ? gated.value : null;
}
