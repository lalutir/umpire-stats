import { describe, expect, it } from 'vitest';
import {
	APP_SECRET_PLACEHOLDER,
	ConfigError,
	KEY_PURPOSES,
	loadConfig,
	PRODUCTION_ARGON2
} from '../../src/lib/server/auth/config';

const LONG_SECRET = 'x'.repeat(48);

describe('loadConfig: APP_SECRET', () => {
	it.each([undefined, '', '   '])(
		'refuses a missing or empty secret (%j), also in development',
		(value) => {
			expect(() => loadConfig({ APP_SECRET: value }, { production: false })).toThrow(ConfigError);
			expect(() => loadConfig({ APP_SECRET: value }, { production: true })).toThrow(
				/APP_SECRET is not set/
			);
		}
	);

	it('refuses the placeholder in production, in any letter case', () => {
		for (const value of [APP_SECRET_PLACEHOLDER, 'CHANGE-ME', ' change-me ']) {
			expect(() => loadConfig({ APP_SECRET: value }, { production: true })).toThrow(/placeholder/);
		}
	});

	it('refuses a secret shorter than 32 characters in production but not in development', () => {
		expect(() => loadConfig({ APP_SECRET: 'a'.repeat(31) }, { production: true })).toThrow(
			/too short/
		);
		expect(() => loadConfig({ APP_SECRET: 'a'.repeat(32) }, { production: true })).not.toThrow();
		expect(() => loadConfig({ APP_SECRET: 'short' }, { production: false })).not.toThrow();
		expect(() =>
			loadConfig({ APP_SECRET: APP_SECRET_PLACEHOLDER }, { production: false })
		).not.toThrow();
	});

	it('never puts the secret in an error message', () => {
		try {
			loadConfig({ APP_SECRET: 'short-secret-value' }, { production: true });
			expect.unreachable();
		} catch (error) {
			expect((error as Error).message).not.toContain('short-secret-value');
		}
	});
});

describe('loadConfig: derived keys', () => {
	const config = loadConfig({ APP_SECRET: LONG_SECRET }, { production: true });

	it('gives every purpose its own 32-byte key', () => {
		const keys = KEY_PURPOSES.map((purpose) => config.key(purpose).toString('hex'));
		expect(new Set(keys).size).toBe(KEY_PURPOSES.length);
		for (const purpose of KEY_PURPOSES) expect(config.key(purpose)).toHaveLength(32);
	});

	it('is deterministic for one secret and different for another', () => {
		const same = loadConfig({ APP_SECRET: LONG_SECRET }, { production: true });
		const other = loadConfig({ APP_SECRET: `${LONG_SECRET}y` }, { production: true });
		expect(same.key('ip-hash').equals(config.key('ip-hash'))).toBe(true);
		expect(other.key('ip-hash').equals(config.key('ip-hash'))).toBe(false);
	});

	it('does not use the secret itself as a key', () => {
		expect(config.key('totp-secret-v1').toString('utf8')).not.toContain(LONG_SECRET);
	});

	it('hmacHex is 64 lower-case hex characters, keyed per purpose', () => {
		const a = config.hmacHex('ip-hash', '203.0.113.9');
		expect(a).toMatch(/^[0-9a-f]{64}$/);
		expect(config.hmacHex('ip-hash', '203.0.113.9')).toBe(a);
		expect(config.hmacHex('identifier-hash', '203.0.113.9')).not.toBe(a);
		expect(config.hmacHex('ip-hash', '203.0.113.10')).not.toBe(a);
	});
});

describe('argon2 parameters', () => {
	it('default to argon2id at the OWASP minimum', () => {
		const config = loadConfig({ APP_SECRET: LONG_SECRET }, { production: true });
		expect(config.argon2).toEqual(PRODUCTION_ARGON2);
		expect(PRODUCTION_ARGON2).toEqual({
			algorithm: 2,
			memoryCost: 19456,
			timeCost: 2,
			parallelism: 1
		});
	});

	it('can be replaced (tests use a cheap cost)', () => {
		const cheap = { ...PRODUCTION_ARGON2, memoryCost: 16, timeCost: 1 };
		expect(
			loadConfig({ APP_SECRET: LONG_SECRET }, { production: true, argon2: cheap }).argon2
		).toBe(cheap);
	});
});
