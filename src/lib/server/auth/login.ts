// The login flows, as plain functions with no SvelteKit imports: password step, second factor
// (TOTP or recovery code) and logout. Enrolment lives in enrolment.ts.
//
//   password OK      -> a PENDING session (15 minutes). Never a long-lived password-only session.
//   second factor OK -> an ACTIVE session (idle 30 days, absolute 90). The only other way to an
//                       active session is a confirmed TOTP enrolment.
//
// Every successful step rotates the session: the presented token is revoked and a new one issued,
// so a token planted before login (fixation) never becomes an authenticated one.

import { and, eq, isNull } from 'drizzle-orm';
import { recoveryCode } from '../db/schema';
import { AUDIT_ACTIONS, hashIp, LOGIN_ENTITY, writeAudit } from './audit';
import type { ClientInfo } from './client-info';
import type { AuthContext, Db } from './context';
import { dummyHash, verifyPassword } from './password';
import { checkLockout, codeAttempt, recordRateLimited } from './rate-limit';
import { findRecoveryHash, hashRecoveryCode, normaliseRecoveryCode } from './recovery';
import {
	deviceLabel,
	issueSession,
	resolveSession,
	revokeByToken,
	rotateSession,
	type IssuedSession
} from './session';
import { verifyTotp } from './totp';
import {
	accountKey,
	claimTotpStep,
	findLiveUserByEmail,
	getLiveUser,
	markLogin,
	readTotpSecret,
	type UserRow
} from './users';

/**
 * The one failure every password-step refusal shares: unknown email, wrong password, locked
 * account or IP, and a full queue. The caller shows one message with one status for all of them.
 */
export interface Refused {
	ok: false;
}

export type PasswordStepResult =
	{ ok: true; session: IssuedSession; next: 'second_factor' | 'enrol' } | Refused;

export async function passwordStep(
	ctx: AuthContext,
	input: {
		email: string;
		password: string;
		presentedToken: string | undefined;
		client: ClientInfo;
	}
): Promise<PasswordStepResult> {
	const key = accountKey(ctx.config, input.email);
	const ipHash = hashIp(ctx.config, input.client.ip);

	const gated = await ctx.gate.run(async (): Promise<PasswordStepResult> => {
		const locked = checkLockout(ctx, { accountKey: key, ipHash }).locked;
		const found = findLiveUserByEmail(ctx.db, input.email);

		// Exactly one argon2 verify per attempt, whether the email exists, the account is locked
		// or neither: the time taken says nothing. The result is ignored while locked.
		const stored = found?.passwordHash ?? (await dummyHash(ctx.config.argon2));
		const matches = await verifyPassword(stored, input.password);

		if (locked) {
			recordRateLimited(ctx, { accountKey: key, ipHash, userId: found?.id ?? null });
			return { ok: false };
		}
		if (!found || !matches) {
			writeAudit(ctx.db, ctx.now(), {
				action: AUDIT_ACTIONS.passwordFailed,
				userId: found?.id ?? null,
				entity: LOGIN_ENTITY,
				entityId: key,
				ipHash
			});
			return { ok: false };
		}

		const issued = rotateSession(ctx, {
			presentedToken: input.presentedToken,
			userId: found.id,
			state: 'pending',
			deviceLabel: deviceLabel(input.client.userAgent),
			inside: (tx) =>
				writeAudit(tx, ctx.now(), {
					action: AUDIT_ACTIONS.passwordOk,
					userId: found.id,
					entity: LOGIN_ENTITY,
					entityId: key,
					ipHash
				})
		});
		return {
			ok: true,
			session: issued,
			next: found.totpEnabled === 1 ? 'second_factor' : 'enrol'
		};
	});

	return gated.ok ? gated.value : { ok: false };
}

export type SecondFactorResult =
	| { ok: true; session: IssuedSession }
	/** No usable pending session: the page sends the person back to the password step. */
	| { ok: false; reason: 'no_session' }
	| { ok: false; reason: 'invalid' };

/**
 * The second step: a 6-digit TOTP code, or else a recovery code. A TOTP code is accepted once
 * (compare-and-set on user.totp_last_step); a recovery code is marked used, not deleted.
 */
export async function secondFactorStep(
	ctx: AuthContext,
	input: { presentedToken: string | undefined; code: string; client: ClientInfo }
): Promise<SecondFactorResult> {
	const pending = resolveSession(ctx, input.presentedToken);
	if (pending.level !== 'pending') return { ok: false, reason: 'no_session' };

	const issued = await codeAttempt(
		ctx,
		{ userId: pending.user.id, email: pending.user.email, ip: input.client.ip },
		() => {
			// Re-read inside the gate: the session may have been revoked while this waited.
			const live = resolveSession(ctx, input.presentedToken);
			if (live.level !== 'pending') return null;
			const row = getLiveUser(ctx.db, live.user.id);
			if (!row || !row.totpSecretEncrypted) return null;
			return completeSecondFactor(ctx, row, input);
		}
	);
	return issued ? { ok: true, session: issued } : { ok: false, reason: 'invalid' };
}

function completeSecondFactor(
	ctx: AuthContext,
	row: UserRow,
	input: { presentedToken: string | undefined; code: string; client: ClientInfo }
): IssuedSession | null {
	const typed = input.code.trim();
	const digits = typed.replace(/\s+/g, '');
	const key = accountKey(ctx.config, row.email);
	const ipHash = hashIp(ctx.config, input.client.ip);

	// Rotation, last-login and the login.success row commit together with the claim.
	const finish = (tx: Db, reason: 'totp' | 'recovery_code', now: Date): IssuedSession => {
		revokeByToken(tx, now, input.presentedToken);
		const issued = issueSession(tx, now, {
			userId: row.id,
			state: 'active',
			deviceLabel: deviceLabel(input.client.userAgent)
		});
		markLogin(tx, row.id, now);
		writeAudit(tx, now, {
			action: AUDIT_ACTIONS.loginSuccess,
			userId: row.id,
			entity: LOGIN_ENTITY,
			entityId: key,
			ipHash,
			detail: { reason }
		});
		return issued;
	};

	if (/^\d{6}$/.test(digits)) {
		const secret = readTotpSecret(ctx.config, row);
		if (!secret) return null;
		const now = ctx.now();
		const result = verifyTotp(secret, digits, now.getTime(), row.totpLastStep);
		if (!result.ok) return null;
		return ctx.db.transaction(
			(tx) => (claimTotpStep(tx, row.id, result.step, now) ? finish(tx, 'totp', now) : null),
			{ behavior: 'immediate' }
		);
	}

	const normalised = normaliseRecoveryCode(typed);
	if (!normalised) return null;
	const candidates = ctx.db
		.select({ id: recoveryCode.id, codeHash: recoveryCode.codeHash })
		.from(recoveryCode)
		.where(
			and(
				eq(recoveryCode.userId, row.id),
				isNull(recoveryCode.deletedAt),
				isNull(recoveryCode.usedAt)
			)
		)
		.all();
	const index = findRecoveryHash(
		candidates.map((candidate) => candidate.codeHash),
		hashRecoveryCode(ctx.config, normalised)
	);
	if (index === -1) return null;

	const now = ctx.now();
	return ctx.db.transaction(
		(tx) => {
			const used = tx
				.update(recoveryCode)
				.set({ usedAt: now.toISOString(), updatedAt: now.toISOString() })
				.where(
					and(
						eq(recoveryCode.id, candidates[index].id),
						isNull(recoveryCode.usedAt),
						isNull(recoveryCode.deletedAt)
					)
				)
				.run();
			if (used.changes !== 1) return null;
			writeAudit(tx, now, {
				action: AUDIT_ACTIONS.recoveryCodeUsed,
				userId: row.id,
				entity: 'recovery_code',
				entityId: candidates[index].id,
				ipHash
			});
			return finish(tx, 'recovery_code', now);
		},
		{ behavior: 'immediate' }
	);
}

/**
 * Logs out: revokes the session behind the cookie. Idempotent and allowed in any session state.
 * An audit row is written only when a live session was actually revoked.
 */
export function logout(
	ctx: AuthContext,
	input: { token: string | undefined; client: ClientInfo }
): boolean {
	return ctx.db.transaction(
		(tx) => {
			const now = ctx.now();
			const revoked = revokeByToken(tx, now, input.token);
			if (!revoked) return false;
			writeAudit(tx, now, {
				action: AUDIT_ACTIONS.logout,
				userId: revoked.userId,
				entity: 'session',
				entityId: revoked.id,
				ipHash: hashIp(ctx.config, input.client.ip)
			});
			return true;
		},
		{ behavior: 'immediate' }
	);
}
