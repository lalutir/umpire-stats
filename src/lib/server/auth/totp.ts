// TOTP (RFC 6238, built on HOTP RFC 4226) on node:crypto, plus the encryption of the stored secret.
// SHA-1, 6 digits, 30 second steps: the combination every authenticator app supports. A code is
// accepted within one step either side of now (clock drift), and never twice (replay protection
// is the caller's job: it stores the accepted step, see users.ts).

import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	randomBytes,
	timingSafeEqual
} from 'node:crypto';
import { base32Decode, base32Encode } from './base32';

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Steps either side of the current one that are still accepted. */
export const TOTP_WINDOW = 1;
export const TOTP_ISSUER = 'KNHB Statistieken';

/** A fresh 160-bit secret, base32 encoded (32 characters). */
export function generateTotpSecret(): string {
	return base32Encode(randomBytes(20));
}

/** HOTP (RFC 4226): the truncated HMAC-SHA-1 of the counter. */
export function hotp(secret: Uint8Array, counter: number, digits: number = TOTP_DIGITS): string {
	const message = Buffer.alloc(8);
	message.writeBigUInt64BE(BigInt(counter));
	const digest = createHmac('sha1', secret).update(message).digest();
	const offset = digest[digest.length - 1] & 0x0f;
	const binary =
		((digest[offset] & 0x7f) << 24) |
		(digest[offset + 1] << 16) |
		(digest[offset + 2] << 8) |
		digest[offset + 3];
	return String(binary % 10 ** digits).padStart(digits, '0');
}

/** The time step (counter) of an instant in Unix milliseconds. */
export function totpStep(nowMs: number): number {
	return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

/** The code an authenticator shows at `nowMs`. Used by tests and the e2e helper. */
export function totpCode(
	secretBase32: string,
	nowMs: number,
	digits: number = TOTP_DIGITS
): string {
	return hotp(base32Decode(secretBase32), totpStep(nowMs), digits);
}

export type TotpResult = { ok: true; step: number } | { ok: false };

/**
 * Checks a 6-digit code against the steps now-1, now and now+1. Only a step greater than
 * `lastStep` (the last one accepted for this user) counts, so a code cannot be used twice and an
 * older code cannot be replayed. All three candidates are always compared, in constant time, with
 * no early exit. The caller must still store the returned step with a compare-and-set.
 */
export function verifyTotp(
	secretBase32: string,
	code: string,
	nowMs: number,
	lastStep: number | null
): TotpResult {
	const submitted = Buffer.from(/^\d{6}$/.test(code) ? code : '------');
	const secret = base32Decode(secretBase32);
	const current = totpStep(nowMs);
	let matched: number | null = null;
	for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step += 1) {
		const expected = Buffer.from(hotp(secret, step));
		const equal = timingSafeEqual(expected, submitted);
		if (equal && (lastStep === null || step > lastStep) && (matched === null || step > matched)) {
			matched = step;
		}
	}
	return matched === null ? { ok: false } : { ok: true, step: matched };
}

/** otpauth:// link for authenticator apps (also the content of a QR code). */
export function otpauthUri(email: string, secretBase32: string): string {
	const label = `${encodeURIComponent(TOTP_ISSUER)}:${encodeURIComponent(email)}`;
	const query = new URLSearchParams({
		secret: secretBase32,
		issuer: TOTP_ISSUER,
		algorithm: 'SHA1',
		digits: String(TOTP_DIGITS),
		period: String(TOTP_PERIOD_SECONDS)
	});
	return `otpauth://totp/${label}?${query.toString()}`;
}

/** The base32 secret in groups of four for reading aloud or typing: "ABCD EFGH ...". */
export function groupSecret(secretBase32: string): string {
	return secretBase32.match(/.{1,4}/g)?.join(' ') ?? secretBase32;
}

const SECRET_PREFIX = 'v1:';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export class SecretDecryptionError extends Error {
	override name = 'SecretDecryptionError';
}

/**
 * Encrypts the base32 secret with AES-256-GCM. The output is 'v1:' + base64url(iv + ciphertext +
 * tag). The user id is bound in as additional authenticated data, so a ciphertext copied to
 * another user's row does not decrypt. `key` is the 32-byte key for 'totp-secret-v1'.
 */
export function encryptSecret(secretBase32: string, userId: string, key: Buffer): string {
	const iv = randomBytes(IV_LENGTH);
	const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
	cipher.setAAD(Buffer.from(userId, 'utf8'));
	const ciphertext = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
	const blob = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]);
	return SECRET_PREFIX + blob.toString('base64url');
}

/** Fails closed: any tamper, wrong key, wrong user or unknown version throws SecretDecryptionError. */
export function decryptSecret(stored: string, userId: string, key: Buffer): string {
	try {
		if (!stored.startsWith(SECRET_PREFIX)) throw new Error('unknown version');
		const blob = Buffer.from(stored.slice(SECRET_PREFIX.length), 'base64url');
		if (blob.length < IV_LENGTH + TAG_LENGTH + 1) throw new Error('too short');
		const iv = blob.subarray(0, IV_LENGTH);
		const tag = blob.subarray(blob.length - TAG_LENGTH);
		const ciphertext = blob.subarray(IV_LENGTH, blob.length - TAG_LENGTH);
		const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
		decipher.setAAD(Buffer.from(userId, 'utf8'));
		decipher.setAuthTag(tag);
		return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
	} catch {
		throw new SecretDecryptionError('The stored TOTP secret cannot be decrypted');
	}
}
