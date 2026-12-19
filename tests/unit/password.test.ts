import { describe, expect, it } from 'vitest';
import { PRODUCTION_ARGON2 } from '../../src/lib/server/auth/config';
import { COMMON_PASSWORDS } from '../../src/lib/server/auth/common-passwords';
import {
	checkPasswordPolicy,
	dummyHash,
	hashPassword,
	needsRehash,
	PASSWORD_MAX_LENGTH,
	PASSWORD_MIN_LENGTH,
	verifyPassword
} from '../../src/lib/server/auth/password';
import { CHEAP_ARGON2 } from '../helpers/auth';

describe('checkPasswordPolicy', () => {
	it('requires at least 12 characters', () => {
		expect(PASSWORD_MIN_LENGTH).toBe(12);
		expect(checkPasswordPolicy('x7Qm-2vL9pRt')).toBeNull(); // exactly 12
		expect(checkPasswordPolicy('x7Qm-2vL9pR')).toBe('too_short'); // 11
		expect(checkPasswordPolicy('')).toBe('too_short');
	});

	it('counts characters, not bytes', () => {
		// 12 characters, 24 bytes: long enough
		expect(checkPasswordPolicy('éàüöäëïñçßøå')).toBeNull();
		// 11 characters, 22 bytes: still too short
		expect(checkPasswordPolicy('éàüöäëïñçßø')).toBe('too_short');
	});

	it('refuses more than 256 characters', () => {
		const long = 'aB3-'.repeat(65); // 260
		expect(long.length).toBeGreaterThan(PASSWORD_MAX_LENGTH);
		expect(checkPasswordPolicy(long)).toBe('too_long');
		expect(checkPasswordPolicy('aB3-xY9_'.repeat(32))).toBeNull(); // exactly 256
	});

	it('refuses common passwords, ignoring case, spaces and dashes', () => {
		expect(checkPasswordPolicy('password1234')).toBe('common');
		expect(checkPasswordPolicy('PassWord1234')).toBe('common');
		expect(checkPasswordPolicy('pass word-1234')).toBe('common');
		expect(checkPasswordPolicy('correct horse battery staple')).toBe('common');
	});

	it('refuses a password of very few different characters', () => {
		expect(checkPasswordPolicy('abababababab')).toBe('common');
		expect(checkPasswordPolicy('zzzzzzzzzzzzzzzz')).toBe('common');
	});

	it('refuses the email address as the password', () => {
		expect(checkPasswordPolicy('owner@example.test', 'Owner@Example.test')).toBe('same_as_email');
		expect(checkPasswordPolicy('owner@example.test', 'someone@example.test')).toBeNull();
	});

	it('accepts a long passphrase', () => {
		expect(checkPasswordPolicy('wolkenkrabber fiets ananas 42')).toBeNull();
	});

	it('has a committed common-password list of about a hundred entries, all 12+ characters', () => {
		expect(COMMON_PASSWORDS.length).toBeGreaterThanOrEqual(90);
		expect(COMMON_PASSWORDS.length).toBeLessThanOrEqual(200);
		for (const entry of COMMON_PASSWORDS) {
			expect(entry.length, entry).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
			expect(checkPasswordPolicy(entry), entry).toBe('common');
		}
	});
});

describe('hashPassword and verifyPassword', () => {
	it('produces an argon2id PHC string and verifies the right password only', async () => {
		const stored = await hashPassword('correct passphrase 123', CHEAP_ARGON2);
		expect(stored).toMatch(/^\$argon2id\$v=19\$m=16,t=1,p=1\$/);
		expect(await verifyPassword(stored, 'correct passphrase 123')).toBe(true);
		expect(await verifyPassword(stored, 'correct passphrase 124')).toBe(false);
		expect(await verifyPassword(stored, '')).toBe(false);
	});

	it('salts: the same password hashes differently each time', async () => {
		const a = await hashPassword('same passphrase 123', CHEAP_ARGON2);
		const b = await hashPassword('same passphrase 123', CHEAP_ARGON2);
		expect(a).not.toBe(b);
	});

	it('treats a malformed stored hash as a mismatch instead of throwing', async () => {
		expect(await verifyPassword('not-a-hash', 'whatever passphrase')).toBe(false);
		expect(await verifyPassword('', 'whatever passphrase')).toBe(false);
	});

	// The one test with the real cost: proves production parameters work and produce argon2id.
	it('hashes with the production parameters (argon2id, 19 MiB, 2 passes)', async () => {
		const stored = await hashPassword('production cost check 1', PRODUCTION_ARGON2);
		expect(stored).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
		expect(await verifyPassword(stored, 'production cost check 1')).toBe(true);
		expect(needsRehash(stored, PRODUCTION_ARGON2)).toBe(false);
	});
});

describe('needsRehash', () => {
	it('is false for a hash made with the current parameters and true for weaker ones', async () => {
		const cheap = await hashPassword('rehash check passphrase', CHEAP_ARGON2);
		expect(needsRehash(cheap, CHEAP_ARGON2)).toBe(false);
		expect(needsRehash(cheap, { ...CHEAP_ARGON2, memoryCost: 32 })).toBe(true);
		expect(needsRehash(cheap, { ...CHEAP_ARGON2, timeCost: 2 })).toBe(true);
	});

	it('is false when the stored hash is stronger than the policy, true for garbage', async () => {
		const strong = await hashPassword('rehash check passphrase', {
			...CHEAP_ARGON2,
			memoryCost: 64
		});
		expect(needsRehash(strong, CHEAP_ARGON2)).toBe(false);
		expect(needsRehash('garbage', CHEAP_ARGON2)).toBe(true);
	});
});

describe('dummyHash', () => {
	it('is a real argon2id hash with the given parameters that no password matches', async () => {
		const dummy = await dummyHash(CHEAP_ARGON2);
		expect(dummy).toMatch(/^\$argon2id\$v=19\$m=16,t=1,p=1\$/);
		expect(await verifyPassword(dummy, 'anything at all 123')).toBe(false);
	});

	it('is memoised per parameter set', async () => {
		expect(await dummyHash(CHEAP_ARGON2)).toBe(await dummyHash(CHEAP_ARGON2));
		const other = await dummyHash({ ...CHEAP_ARGON2, memoryCost: 24 });
		expect(other).not.toBe(await dummyHash(CHEAP_ARGON2));
		expect(other).toMatch(/m=24,/);
	});
});
