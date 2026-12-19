// Seeds an owner account the way production does (through createUser, the CLI path), optionally
// with TOTP already enrolled. No vitest imports: the Playwright worker uses this file too.

import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Algorithm } from '@node-rs/argon2';
import type { Argon2Params } from '../../src/lib/server/auth/config';
import type { AuthContext } from '../../src/lib/server/auth/context';
import { generateRecoveryCodes, hashRecoveryCode } from '../../src/lib/server/auth/recovery';
import { encryptSecret, generateTotpSecret } from '../../src/lib/server/auth/totp';
import { createUser, getLiveUser, type UserRow } from '../../src/lib/server/auth/users';
import { recoveryCode, user } from '../../src/lib/server/db/schema';
import { uuidv7 } from '../../src/lib/uuid';

/** Smallest legal argon2id cost: tests that hash many passwords must stay fast. */
export const CHEAP_ARGON2: Argon2Params = {
	algorithm: 2 as Algorithm,
	memoryCost: 16,
	timeCost: 1,
	parallelism: 1
};

export const DEFAULT_PASSWORD = 'Wolkenkrabber-fiets-42';

export interface SeededUser {
	user: UserRow;
	email: string;
	password: string;
	/** Set when `totp: true`. */
	secret?: string;
	/** Plaintext recovery codes (normalised, no dash), set when `totp: true`. */
	recoveryCodes?: string[];
}

let seedCounter = 0;

/** Creates a user through createUser (the CLI path). With `totp: true` TOTP is already enrolled. */
export async function seedUser(
	ctx: Pick<AuthContext, 'db' | 'config' | 'now'>,
	options: { email?: string; password?: string; totp?: boolean } = {}
): Promise<SeededUser> {
	seedCounter += 1;
	const email =
		options.email ?? `owner${seedCounter}-${randomBytes(4).toString('hex')}@example.test`;
	const password = options.password ?? DEFAULT_PASSWORD;
	let row = await createUser(ctx, { email, password });
	if (!options.totp) return { user: row, email, password };

	const secret = generateTotpSecret();
	const recoveryCodes = generateRecoveryCodes();
	const at = ctx.now().toISOString();
	ctx.db
		.update(user)
		.set({
			totpSecretEncrypted: encryptSecret(secret, row.id, ctx.config.key('totp-secret-v1')),
			totpEnabled: 1,
			updatedAt: at
		})
		.where(eq(user.id, row.id))
		.run();
	for (const code of recoveryCodes) {
		ctx.db
			.insert(recoveryCode)
			.values({
				id: uuidv7(),
				userId: row.id,
				codeHash: hashRecoveryCode(ctx.config, code),
				createdAt: at,
				updatedAt: at
			})
			.run();
	}
	row = getLiveUser(ctx.db, row.id)!;
	return { user: row, email, password, secret, recoveryCodes };
}
