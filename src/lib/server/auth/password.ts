// Password policy and argon2id hashing. @node-rs/argon2 runs the hash on the libuv thread pool, so
// a verify never blocks the event loop. Parameters are injected (see config.ts): production uses
// the real cost, tests use a cheap one.

import { hash, parseOptions, verify } from '@node-rs/argon2';
import type { Argon2Params } from './config';
import { COMMON_PASSWORDS } from './common-passwords';

export const PASSWORD_MIN_LENGTH = 12;
/** Upper bound so a request cannot make the server hash megabytes. */
export const PASSWORD_MAX_LENGTH = 256;

export type PasswordProblem = 'too_short' | 'too_long' | 'common' | 'same_as_email';

const COMMON = new Set(COMMON_PASSWORDS.map(normaliseForCommonList));

function normaliseForCommonList(value: string): string {
	return value.toLowerCase().replace(/[\s_-]+/g, '');
}

/**
 * The first problem with a new password, or null when it is acceptable. Length is counted in
 * characters (code points), not bytes. Used by the owner CLI only: nothing else sets passwords.
 */
export function checkPasswordPolicy(password: string, email?: string): PasswordProblem | null {
	const length = [...password].length;
	if (length < PASSWORD_MIN_LENGTH) return 'too_short';
	if (length > PASSWORD_MAX_LENGTH) return 'too_long';
	const comparable = normaliseForCommonList(password);
	// Fewer than five different characters (aaaaaaaaaaaa, abababababab) is as weak as a list entry.
	if (COMMON.has(comparable) || new Set(comparable).size < 5) return 'common';
	if (email && comparable === normaliseForCommonList(email)) return 'same_as_email';
	return null;
}

/** argon2id, PHC string format ("$argon2id$v=19$m=...,t=...,p=...$salt$hash"). */
export async function hashPassword(password: string, params: Argon2Params): Promise<string> {
	return hash(password, { ...params });
}

/** True when the password matches. A malformed stored hash counts as a mismatch, never a throw. */
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
	try {
		return await verify(stored, password);
	} catch {
		return false;
	}
}

/**
 * True when a stored hash was made with weaker parameters than the current policy. A detector
 * only: the app has no code path that sets a password, so nothing rehashes on login. Raising the
 * cost later means the CLI (or a follow-up) acts on this.
 */
export function needsRehash(stored: string, params: Argon2Params): boolean {
	try {
		const current = parseOptions(stored);
		return (
			current.algorithm !== params.algorithm ||
			current.memoryCost < params.memoryCost ||
			current.timeCost < params.timeCost ||
			current.parallelism !== params.parallelism
		);
	} catch {
		return true;
	}
}

const dummyHashes = new Map<string, Promise<string>>();

/**
 * A valid argon2id hash of a random string, made with the same parameters as real hashes. The
 * login step verifies against it when the email is unknown or the account is locked, so every
 * attempt costs one verify and the timing does not tell which case it was. Memoised per
 * parameter set.
 */
export function dummyHash(params: Argon2Params): Promise<string> {
	const key = `${params.algorithm}/${params.memoryCost}/${params.timeCost}/${params.parallelism}`;
	let promise = dummyHashes.get(key);
	if (!promise) {
		promise = hashPassword(`dummy-${crypto.randomUUID()}-${crypto.randomUUID()}`, params);
		dummyHashes.set(key, promise);
	}
	return promise;
}
