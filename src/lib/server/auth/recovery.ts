// One-time recovery codes for a lost authenticator. A code is 10 base32 characters (50 bits),
// shown as "xxxxx-xxxxx" and stored only as a keyed HMAC (key derived from APP_SECRET), so a
// copy of the database alone is not enough to check guesses offline.

import { randomInt, timingSafeEqual } from 'node:crypto';
import { BASE32_ALPHABET } from './base32';
import type { AuthConfig } from './config';

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_LENGTH = 10;

const SHAPE = /^[A-Z2-7]{10}$/;

/** `count` distinct random codes in their normalised form (no dash). */
export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
	const codes = new Set<string>();
	while (codes.size < count) {
		let code = '';
		for (let i = 0; i < RECOVERY_CODE_LENGTH; i += 1) code += BASE32_ALPHABET[randomInt(32)];
		codes.add(code);
	}
	return [...codes];
}

/** "ABCDEFGHJK" -> "ABCDE-FGHJK", for showing once. */
export function formatRecoveryCode(code: string): string {
	return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Upper case, without dashes and spaces. Null when the result is not a recovery code. */
export function normaliseRecoveryCode(input: string): string | null {
	const clean = input.toUpperCase().replace(/[\s-]+/g, '');
	return SHAPE.test(clean) ? clean : null;
}

/** Hex HMAC of a normalised code, the value stored in recovery_code.code_hash. */
export function hashRecoveryCode(config: AuthConfig, normalised: string): string {
	return config.hmacHex('recovery-code-v1', normalised);
}

/**
 * Index of the stored hash that equals `candidate`, or -1. Compares against every hash in
 * constant time per comparison, without stopping at the first match.
 */
export function findRecoveryHash(storedHashes: readonly string[], candidate: string): number {
	const wanted = Buffer.from(candidate);
	let found = -1;
	storedHashes.forEach((stored, index) => {
		const buffer = Buffer.from(stored);
		if (buffer.length === wanted.length && timingSafeEqual(buffer, wanted) && found === -1) {
			found = index;
		}
	});
	return found;
}
