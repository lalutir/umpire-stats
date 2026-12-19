// Auth configuration: the one secret (APP_SECRET), the keys derived from it, and the argon2
// parameters. Nothing here reads process.env or $env: the caller passes the environment in, so the
// same code runs in the SvelteKit server, in the owner CLI and in tests.
//
// Relative imports only: the CLI bundle and the Playwright worker load this file outside Vite.

import { createHmac, hkdfSync } from 'node:crypto';
import type { Algorithm } from '@node-rs/argon2';

/** The value in .env.example. Accepted in development, refused in production. */
export const APP_SECRET_PLACEHOLDER = 'change-me';

/** `openssl rand -base64 48` gives 64 characters; 32 is the floor. */
export const MIN_PRODUCTION_SECRET_LENGTH = 32;

/**
 * What a derived key is used for. Each purpose gets its own key, so a value computed for one
 * purpose (an IP hash, say) can never be replayed as another (a recovery-code hash).
 */
export const KEY_PURPOSES = [
	'totp-secret-v1',
	'ip-hash',
	'identifier-hash',
	'recovery-code-v1'
] as const;
export type KeyPurpose = (typeof KEY_PURPOSES)[number];

export interface Argon2Params {
	/** 2 = Argon2id. A number, because the library's enum is ambient and cannot be imported. */
	algorithm: Algorithm;
	memoryCost: number;
	timeCost: number;
	parallelism: number;
}

/** OWASP minimum for argon2id: 19 MiB, 2 passes, 1 lane. About 30 ms on a small droplet. */
export const PRODUCTION_ARGON2: Argon2Params = {
	algorithm: 2 as Algorithm,
	memoryCost: 19456,
	timeCost: 2,
	parallelism: 1
};

export interface AuthConfig {
	production: boolean;
	argon2: Argon2Params;
	/** A 32-byte key derived (HKDF-SHA-256) from APP_SECRET for one purpose. */
	key(purpose: KeyPurpose): Buffer;
	/** Hex HMAC-SHA-256 of `value` under the key for `purpose`. */
	hmacHex(purpose: KeyPurpose, value: string): string;
}

export class ConfigError extends Error {
	override name = 'ConfigError';
}

const HKDF_SALT = 'knhb-statistieken/auth/v1';

/**
 * Validates the environment and returns the auth configuration. Throws a ConfigError with a
 * message that says what to fix. Production needs an APP_SECRET of at least 32 characters that is
 * not the placeholder; development only needs a non-empty one.
 */
export function loadConfig(
	env: Record<string, string | undefined>,
	options: { production: boolean; argon2?: Argon2Params }
): AuthConfig {
	const secret = env.APP_SECRET;
	if (!secret || secret.trim() === '') {
		throw new ConfigError(
			'APP_SECRET is not set. Put a long random string in the environment (openssl rand -base64 48).'
		);
	}
	if (options.production) {
		if (secret.trim().toLowerCase() === APP_SECRET_PLACEHOLDER) {
			throw new ConfigError(
				`APP_SECRET is still the placeholder "${APP_SECRET_PLACEHOLDER}". Set a real secret (openssl rand -base64 48).`
			);
		}
		if (secret.length < MIN_PRODUCTION_SECRET_LENGTH) {
			throw new ConfigError(
				`APP_SECRET is too short (${secret.length} characters). Use at least ${MIN_PRODUCTION_SECRET_LENGTH}, for example openssl rand -base64 48.`
			);
		}
	}

	const keys = new Map<KeyPurpose, Buffer>();
	const key = (purpose: KeyPurpose): Buffer => {
		let derived = keys.get(purpose);
		if (!derived) {
			derived = Buffer.from(hkdfSync('sha256', secret, HKDF_SALT, purpose, 32));
			keys.set(purpose, derived);
		}
		return derived;
	};

	return {
		production: options.production,
		argon2: options.argon2 ?? PRODUCTION_ARGON2,
		key,
		hmacHex: (purpose, value) => createHmac('sha256', key(purpose)).update(value).digest('hex')
	};
}
