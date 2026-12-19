// Users and the TOTP state on them. createUser is the only code that sets a password, and only the
// owner CLI (cli.ts) calls it: there is no registration route anywhere.

import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { user } from '../db/schema';
import { uuidv7 } from '../../uuid';
import { AUDIT_ACTIONS, writeAudit } from './audit';
import type { AuthConfig } from './config';
import type { AuthContext, Db } from './context';
import { checkPasswordPolicy, hashPassword, type PasswordProblem } from './password';
import { EMAIL_SHAPE } from './schemas';
import { decryptSecret, SecretDecryptionError } from './totp';

export type UserRow = typeof user.$inferSelect;

/** Trimmed and lower-cased: the form in which an email is stored and looked up. */
export function normaliseEmail(email: string): string {
	return email.trim().toLowerCase();
}

/**
 * Keyed hash that identifies "this login name" in audit_log without storing the text the person
 * typed. The same for a real and an unknown email, so lockouts cannot reveal which exist.
 */
export function accountKey(config: AuthConfig, email: string): string {
	return config.hmacHex('identifier-hash', normaliseEmail(email));
}

export function findLiveUserByEmail(db: Db, email: string): UserRow | undefined {
	return db
		.select()
		.from(user)
		.where(and(eq(user.email, normaliseEmail(email)), isNull(user.deletedAt)))
		.get();
}

export function getLiveUser(db: Db, id: string): UserRow | undefined {
	return db
		.select()
		.from(user)
		.where(and(eq(user.id, id), isNull(user.deletedAt)))
		.get();
}

/** The user's decrypted TOTP secret, or null when none is stored or it cannot be decrypted. */
export function readTotpSecret(config: Pick<AuthConfig, 'key'>, row: UserRow): string | null {
	if (!row.totpSecretEncrypted) return null;
	try {
		return decryptSecret(row.totpSecretEncrypted, row.id, config.key('totp-secret-v1'));
	} catch (error) {
		if (error instanceof SecretDecryptionError) return null;
		throw error;
	}
}

export type CreateUserError = PasswordProblem | 'duplicate_email' | 'invalid_email';

export class CreateUserFailure extends Error {
	override name = 'CreateUserFailure';
	constructor(readonly code: CreateUserError) {
		super(`Cannot create the user: ${code}`);
	}
}

/**
 * Creates the owner account: password policy, argon2id hash, one user row (TOTP not yet enabled)
 * and one auth.user.created audit row, the last two in one transaction. Throws CreateUserFailure.
 * Imported by cli.ts only (a static test pins that).
 */
export async function createUser(
	ctx: Pick<AuthContext, 'db' | 'now'> & { config: Pick<AuthConfig, 'argon2'> },
	input: { email: string; password: string }
): Promise<UserRow> {
	const email = normaliseEmail(input.email);
	if (email.length > 254 || !EMAIL_SHAPE.test(email)) throw new CreateUserFailure('invalid_email');
	const problem = checkPasswordPolicy(input.password, email);
	if (problem) throw new CreateUserFailure(problem);
	if (findLiveUserByEmail(ctx.db, email)) throw new CreateUserFailure('duplicate_email');

	const passwordHash = await hashPassword(input.password, ctx.config.argon2);
	const now = ctx.now();
	const at = now.toISOString();

	return ctx.db.transaction(
		(tx) => {
			// Checked again inside the transaction: the hash took a while.
			if (findLiveUserByEmail(tx, email)) throw new CreateUserFailure('duplicate_email');
			const created = tx
				.insert(user)
				.values({ id: uuidv7(now.getTime()), email, passwordHash, createdAt: at, updatedAt: at })
				.returning()
				.get();
			writeAudit(tx, now, {
				action: AUDIT_ACTIONS.userCreated,
				userId: created.id,
				entity: 'user',
				entityId: created.id
			});
			return created;
		},
		{ behavior: 'immediate' }
	);
}

/**
 * Compare-and-set for TOTP replay protection: records `step` as the last accepted step only if it
 * is newer than the stored one. Returns false when another request got there first, in which case
 * the code must be refused. The single UPDATE is the atomic part; do not read-then-write.
 */
export function claimTotpStep(db: Db, userId: string, step: number, now: Date): boolean {
	const result = db
		.update(user)
		.set({ totpLastStep: step, updatedAt: now.toISOString() })
		.where(
			and(
				eq(user.id, userId),
				isNull(user.deletedAt),
				or(isNull(user.totpLastStep), lt(user.totpLastStep, step))
			)
		)
		.run();
	return result.changes === 1;
}

export function enableTotp(db: Db, userId: string, now: Date): boolean {
	const result = db
		.update(user)
		.set({ totpEnabled: 1, updatedAt: now.toISOString() })
		.where(and(eq(user.id, userId), isNull(user.deletedAt), eq(user.totpEnabled, 0)))
		.run();
	return result.changes === 1;
}

export function markLogin(db: Db, userId: string, now: Date): void {
	const at = now.toISOString();
	db.update(user).set({ lastLoginAt: at, updatedAt: at }).where(eq(user.id, userId)).run();
}

/**
 * Stores the encrypted secret of an unconfirmed enrolment, but only if the column still holds
 * `expected` (null = still empty). Two page loads racing each other therefore end up with one
 * secret, not two. Refused once TOTP is enabled.
 */
export function storeTotpSecret(
	db: Db,
	userId: string,
	encrypted: string,
	now: Date,
	expected: string | null
): boolean {
	const result = db
		.update(user)
		.set({ totpSecretEncrypted: encrypted, updatedAt: now.toISOString() })
		.where(
			and(
				eq(user.id, userId),
				isNull(user.deletedAt),
				eq(user.totpEnabled, 0),
				sql`${user.totpSecretEncrypted} IS ${expected}`
			)
		)
		.run();
	return result.changes === 1;
}
