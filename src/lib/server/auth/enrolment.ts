// TOTP enrolment (forced after the first password login) and recovery-code regeneration. Plain
// functions, no SvelteKit imports.
//
// A new secret is shown to the person (manual key and otpauth link), who confirms it with a code
// from the authenticator. Only then is TOTP enabled, ten recovery codes are created, and the
// session is rotated to an active one. The codes are returned in plaintext exactly once.

import { and, eq, isNull } from 'drizzle-orm';
import { recoveryCode } from '../db/schema';
import { uuidv7 } from '../../uuid';
import { AUDIT_ACTIONS, hashIp, LOGIN_ENTITY, writeAudit } from './audit';
import type { ClientInfo } from './client-info';
import type { AuthContext, Db } from './context';
import { codeAttempt } from './rate-limit';
import { formatRecoveryCode, generateRecoveryCodes, hashRecoveryCode } from './recovery';
import {
	deviceLabel,
	issueSession,
	revokeByToken,
	type IssuedSession,
	type SessionUser
} from './session';
import { encryptSecret, generateTotpSecret, groupSecret, otpauthUri, verifyTotp } from './totp';
import {
	accountKey,
	claimTotpStep,
	enableTotp,
	getLiveUser,
	markLogin,
	readTotpSecret,
	storeTotpSecret
} from './users';

export class EnrolmentError extends Error {
	override name = 'EnrolmentError';
}

export interface EnrolmentOffer {
	/** The base32 secret, as stored (never log it). */
	secret: string;
	/** The same secret in groups of four, for typing into an authenticator. */
	grouped: string;
	/** otpauth:// link that opens an authenticator app on a phone. */
	uri: string;
}

/**
 * The secret to show on the setup page. Idempotent: reloading the page shows the same secret
 * until it is confirmed. A stored secret that cannot be decrypted (APP_SECRET changed before
 * confirmation) is replaced, which is safe because it was never confirmed.
 */
export function beginEnrolment(
	ctx: AuthContext,
	user: Pick<SessionUser, 'id' | 'email'>
): EnrolmentOffer {
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const row = getLiveUser(ctx.db, user.id);
		if (!row) throw new EnrolmentError('The user does not exist');
		if (row.totpEnabled === 1) throw new EnrolmentError('TOTP is already enabled');

		const existing = readTotpSecret(ctx.config, row);
		if (existing) return offer(user.email, existing);

		const secret = generateTotpSecret();
		const stored = storeTotpSecret(
			ctx.db,
			row.id,
			encryptSecret(secret, row.id, ctx.config.key('totp-secret-v1')),
			ctx.now(),
			row.totpSecretEncrypted
		);
		if (stored) return offer(user.email, secret);
		// Another request stored a secret first: read that one on the next round.
	}
	throw new EnrolmentError('Could not store the TOTP secret');
}

function offer(email: string, secret: string): EnrolmentOffer {
	return { secret, grouped: groupSecret(secret), uri: otpauthUri(email, secret) };
}

export type ConfirmResult =
	{ ok: true; session: IssuedSession; recoveryCodes: string[] } | { ok: false };

/** Inserts a fresh set of recovery codes and returns them formatted for display. */
function insertRecoveryCodes(ctx: AuthContext, tx: Db, userId: string, now: Date): string[] {
	const codes = generateRecoveryCodes();
	const at = now.toISOString();
	for (const code of codes) {
		tx.insert(recoveryCode)
			.values({
				id: uuidv7(now.getTime()),
				createdAt: at,
				updatedAt: at,
				userId,
				codeHash: hashRecoveryCode(ctx.config, code)
			})
			.run();
	}
	return codes.map(formatRecoveryCode);
}

/**
 * Confirms the enrolment with a code from the authenticator. On success, in one transaction: the
 * code's step is claimed (replay protection), TOTP is enabled, ten recovery codes are stored as
 * hashes, the session is rotated to an active one and the audit rows are written. A wrong code
 * counts towards the lockout like any other failed second factor.
 */
export async function confirmEnrolment(
	ctx: AuthContext,
	input: {
		user: SessionUser;
		presentedToken: string | undefined;
		code: string;
		client: ClientInfo;
	}
): Promise<ConfirmResult> {
	const result = await codeAttempt(
		ctx,
		{ userId: input.user.id, email: input.user.email, ip: input.client.ip },
		() => {
			const row = getLiveUser(ctx.db, input.user.id);
			if (!row || row.totpEnabled === 1) return null;
			const secret = readTotpSecret(ctx.config, row);
			if (!secret) return null;
			const now = ctx.now();
			const checked = verifyTotp(secret, input.code, now.getTime(), row.totpLastStep);
			if (!checked.ok) return null;

			const key = accountKey(ctx.config, row.email);
			const ipHash = hashIp(ctx.config, input.client.ip);
			return ctx.db.transaction(
				(tx) => {
					if (!claimTotpStep(tx, row.id, checked.step, now)) return null;
					if (!enableTotp(tx, row.id, now)) return null;
					const recoveryCodes = insertRecoveryCodes(ctx, tx, row.id, now);
					revokeByToken(tx, now, input.presentedToken);
					const session = issueSession(tx, now, {
						userId: row.id,
						state: 'active',
						deviceLabel: deviceLabel(input.client.userAgent)
					});
					markLogin(tx, row.id, now);
					writeAudit(tx, now, {
						action: AUDIT_ACTIONS.totpEnrolled,
						userId: row.id,
						entity: 'user',
						entityId: row.id,
						ipHash
					});
					// The person is now logged in with both factors: that is a login success too, and
					// it clears the failure count of the account.
					writeAudit(tx, now, {
						action: AUDIT_ACTIONS.loginSuccess,
						userId: row.id,
						entity: LOGIN_ENTITY,
						entityId: key,
						ipHash,
						detail: { reason: 'enrolment' }
					});
					return { session, recoveryCodes };
				},
				{ behavior: 'immediate' }
			);
		}
	);
	return result ? { ok: true, ...result } : { ok: false };
}

export type RegenerateResult = { ok: true; recoveryCodes: string[] } | { ok: false };

/**
 * Replaces the recovery codes. Needs a valid current TOTP code. The old codes are soft-deleted
 * (they stop working, the rows stay) and ten new ones are returned once. A wrong code counts as
 * a failed second factor.
 */
export async function regenerateRecoveryCodes(
	ctx: AuthContext,
	input: { user: SessionUser; code: string; client: ClientInfo }
): Promise<RegenerateResult> {
	const codes = await codeAttempt(
		ctx,
		{ userId: input.user.id, email: input.user.email, ip: input.client.ip },
		() => {
			const row = getLiveUser(ctx.db, input.user.id);
			if (!row || row.totpEnabled !== 1) return null;
			const secret = readTotpSecret(ctx.config, row);
			if (!secret) return null;
			const now = ctx.now();
			const checked = verifyTotp(secret, input.code, now.getTime(), row.totpLastStep);
			if (!checked.ok) return null;

			return ctx.db.transaction(
				(tx) => {
					if (!claimTotpStep(tx, row.id, checked.step, now)) return null;
					const at = now.toISOString();
					tx.update(recoveryCode)
						.set({ deletedAt: at, updatedAt: at })
						.where(and(eq(recoveryCode.userId, row.id), isNull(recoveryCode.deletedAt)))
						.run();
					const fresh = insertRecoveryCodes(ctx, tx, row.id, now);
					writeAudit(tx, now, {
						action: AUDIT_ACTIONS.recoveryCodesRegenerated,
						userId: row.id,
						entity: 'user',
						entityId: row.id,
						ipHash: hashIp(ctx.config, input.client.ip)
					});
					return fresh;
				},
				{ behavior: 'immediate' }
			);
		}
	);
	return codes ? { ok: true, recoveryCodes: codes } : { ok: false };
}

/** How many recovery codes the user can still use (for the settings page). */
export function countUsableRecoveryCodes(ctx: AuthContext, userId: string): number {
	return ctx.db
		.select({ id: recoveryCode.id })
		.from(recoveryCode)
		.where(
			and(
				eq(recoveryCode.userId, userId),
				isNull(recoveryCode.deletedAt),
				isNull(recoveryCode.usedAt)
			)
		)
		.all().length;
}
