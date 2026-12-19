import { describe, expect, it } from 'vitest';
import {
	findRecoveryHash,
	formatRecoveryCode,
	generateRecoveryCodes,
	hashRecoveryCode,
	normaliseRecoveryCode,
	RECOVERY_CODE_COUNT
} from '../../src/lib/server/auth/recovery';
import { testConfig } from '../helpers/auth';

describe('generateRecoveryCodes', () => {
	it('makes ten distinct codes of ten base32 characters', () => {
		const codes = generateRecoveryCodes();
		expect(RECOVERY_CODE_COUNT).toBe(10);
		expect(codes).toHaveLength(10);
		expect(new Set(codes).size).toBe(10);
		for (const code of codes) expect(code).toMatch(/^[A-Z2-7]{10}$/);
	});

	it('is different on every call', () => {
		expect(generateRecoveryCodes().join()).not.toBe(generateRecoveryCodes().join());
	});
});

describe('formatRecoveryCode and normaliseRecoveryCode', () => {
	it('shows a code as xxxxx-xxxxx and accepts it back in any common spelling', () => {
		expect(formatRecoveryCode('ABCDEFGHJK')).toBe('ABCDE-FGHJK');
		expect(normaliseRecoveryCode('ABCDE-FGHJK')).toBe('ABCDEFGHJK');
		expect(normaliseRecoveryCode('abcde-fghjk')).toBe('ABCDEFGHJK');
		expect(normaliseRecoveryCode(' abcde fghjk ')).toBe('ABCDEFGHJK');
		expect(normaliseRecoveryCode('ABCDEFGHJK')).toBe('ABCDEFGHJK');
	});

	it.each(['', '123456', 'ABCDE-FGHJ', 'ABCDE-FGHJKL', 'ABCDE-FGHJ1', 'ABCDE-FGHJ!'])(
		'returns null for %j',
		(input) => {
			expect(normaliseRecoveryCode(input)).toBeNull();
		}
	);
});

describe('hashRecoveryCode', () => {
	const config = testConfig();

	it('is a keyed 64-character hex digest that does not contain the code', () => {
		const hash = hashRecoveryCode(config, 'ABCDEFGHJK');
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
		expect(hash.toLowerCase()).not.toContain('abcdefghjk');
		expect(hashRecoveryCode(config, 'ABCDEFGHJK')).toBe(hash);
		expect(hashRecoveryCode(config, 'ABCDEFGHJL')).not.toBe(hash);
	});

	it('changes with APP_SECRET (a copy of the database alone cannot check guesses)', () => {
		const other = testConfig({ secret: 'another-secret-for-the-recovery-test-0123456789' });
		expect(hashRecoveryCode(other, 'ABCDEFGHJK')).not.toBe(hashRecoveryCode(config, 'ABCDEFGHJK'));
	});
});

describe('findRecoveryHash', () => {
	const config = testConfig();
	const stored = ['AAAAAAAAAA', 'BBBBBBBBBB', 'CCCCCCCCCC'].map((c) => hashRecoveryCode(config, c));

	it('returns the index of the matching hash, or -1', () => {
		expect(findRecoveryHash(stored, hashRecoveryCode(config, 'BBBBBBBBBB'))).toBe(1);
		expect(findRecoveryHash(stored, hashRecoveryCode(config, 'CCCCCCCCCC'))).toBe(2);
		expect(findRecoveryHash(stored, hashRecoveryCode(config, 'DDDDDDDDDD'))).toBe(-1);
		expect(findRecoveryHash([], hashRecoveryCode(config, 'AAAAAAAAAA'))).toBe(-1);
	});

	it('ignores entries of another length instead of throwing', () => {
		expect(findRecoveryHash(['short', ...stored], hashRecoveryCode(config, 'AAAAAAAAAA'))).toBe(1);
	});
});
