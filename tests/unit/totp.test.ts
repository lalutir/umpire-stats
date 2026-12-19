import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode } from '../../src/lib/server/auth/base32';
import {
	decryptSecret,
	encryptSecret,
	generateTotpSecret,
	groupSecret,
	hotp,
	otpauthUri,
	SecretDecryptionError,
	TOTP_PERIOD_SECONDS,
	totpCode,
	totpStep,
	verifyTotp
} from '../../src/lib/server/auth/totp';
import { testConfig } from '../helpers/auth';

// RFC 6238 appendix B, SHA-1 column. The shared secret is the ASCII string "12345678901234567890";
// the RFC lists 8-digit codes.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const RFC_VECTORS: Array<[number, string]> = [
	[59, '94287082'],
	[1111111109, '07081804'],
	[1111111111, '14050471'],
	[1234567890, '89005924'],
	[2000000000, '69279037'],
	[20000000000, '65353130']
];

describe('RFC 6238 test vectors', () => {
	it.each(RFC_VECTORS)('at Unix time %i the 8-digit code is %s', (seconds, expected) => {
		expect(totpCode(RFC_SECRET, seconds * 1000, 8)).toBe(expected);
	});

	it('gives the 6-digit code as the last 6 digits of the 8-digit one', () => {
		for (const [seconds, expected] of RFC_VECTORS) {
			expect(totpCode(RFC_SECRET, seconds * 1000)).toBe(expected.slice(2));
		}
	});
});

describe('RFC 4226 test vectors (HOTP)', () => {
	it.each([
		[0, '755224'],
		[1, '287082'],
		[2, '359152'],
		[9, '520489']
	])('counter %i gives %s', (counter, expected) => {
		expect(hotp(Buffer.from('12345678901234567890'), counter)).toBe(expected);
	});
});

describe('base32', () => {
	it('round-trips and ignores case, spaces and padding when decoding', () => {
		const bytes = Buffer.from('hello, authenticator');
		const encoded = base32Encode(bytes);
		expect(encoded).toMatch(/^[A-Z2-7]+$/);
		expect(base32Decode(encoded).equals(bytes)).toBe(true);
		expect(base32Decode(encoded.toLowerCase()).equals(bytes)).toBe(true);
		expect(base32Decode(groupSecret(encoded)).equals(bytes)).toBe(true);
		expect(base32Decode(`${encoded}====`).equals(bytes)).toBe(true);
	});

	it('matches the RFC 4648 vectors', () => {
		expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
		expect(base32Encode(Buffer.from('fooba'))).toBe('MZXW6YTB');
		expect(base32Encode(Buffer.from(''))).toBe('');
	});

	it('rejects a character outside the alphabet', () => {
		expect(() => base32Decode('ABC1')).toThrow(RangeError);
		expect(() => base32Decode('ABC!')).toThrow(RangeError);
	});
});

describe('generateTotpSecret', () => {
	it('is 32 base32 characters (160 bits) and different every time', () => {
		const a = generateTotpSecret();
		expect(a).toMatch(/^[A-Z2-7]{32}$/);
		expect(base32Decode(a)).toHaveLength(20);
		expect(generateTotpSecret()).not.toBe(a);
	});
});

describe('verifyTotp', () => {
	const secret = generateTotpSecret();
	const now = Date.UTC(2026, 8, 12, 10, 0, 15);
	const step = totpStep(now);
	const codeAt = (offset: number) => totpCode(secret, (step + offset) * TOTP_PERIOD_SECONDS * 1000);

	it('accepts the current step and one step either side', () => {
		expect(verifyTotp(secret, codeAt(0), now, null)).toEqual({ ok: true, step });
		expect(verifyTotp(secret, codeAt(-1), now, null)).toEqual({ ok: true, step: step - 1 });
		expect(verifyTotp(secret, codeAt(1), now, null)).toEqual({ ok: true, step: step + 1 });
	});

	it('rejects two steps away in either direction', () => {
		expect(verifyTotp(secret, codeAt(-2), now, null).ok).toBe(false);
		expect(verifyTotp(secret, codeAt(2), now, null).ok).toBe(false);
	});

	it('rejects the same step a second time (replay) and every earlier step', () => {
		const first = verifyTotp(secret, codeAt(0), now, null);
		expect(first.ok).toBe(true);
		const lastStep = first.ok ? first.step : 0;
		expect(verifyTotp(secret, codeAt(0), now, lastStep).ok).toBe(false);
		expect(verifyTotp(secret, codeAt(-1), now, lastStep).ok).toBe(false);
		// the next step is still fine
		expect(verifyTotp(secret, codeAt(1), now, lastStep)).toEqual({ ok: true, step: step + 1 });
	});

	it.each(['', '12345', '1234567', 'abcdef', '12 456', '１２３４５６'])(
		'rejects a code of the wrong shape: %j',
		(code) => {
			expect(verifyTotp(secret, code, now, null).ok).toBe(false);
		}
	);

	it('rejects a code made with another secret', () => {
		const accepted = [codeAt(-1), codeAt(0), codeAt(1)];
		let other = totpCode(generateTotpSecret(), now);
		// a 6-digit code collides with one of the three valid ones about 3 times in a million
		while (accepted.includes(other)) other = totpCode(generateTotpSecret(), now);
		expect(verifyTotp(secret, other, now, null).ok).toBe(false);
	});
});

describe('otpauthUri', () => {
	it('carries the secret, issuer and the SHA1/6/30 parameters', () => {
		const uri = otpauthUri('owner@example.test', 'ABCDEFGHIJKLMNOP');
		const url = new URL(uri);
		expect(url.protocol).toBe('otpauth:');
		expect(url.host).toBe('totp');
		expect(decodeURIComponent(url.pathname)).toBe('/KNHB Statistieken:owner@example.test');
		expect(url.searchParams.get('secret')).toBe('ABCDEFGHIJKLMNOP');
		expect(url.searchParams.get('issuer')).toBe('KNHB Statistieken');
		expect(url.searchParams.get('algorithm')).toBe('SHA1');
		expect(url.searchParams.get('digits')).toBe('6');
		expect(url.searchParams.get('period')).toBe('30');
	});
});

describe('secret encryption (AES-256-GCM)', () => {
	const key = testConfig().key('totp-secret-v1');
	const userId = '0192b3a4-0000-7000-8000-000000000001';

	it('round-trips and the ciphertext does not contain the secret', () => {
		const secret = generateTotpSecret();
		const stored = encryptSecret(secret, userId, key);
		expect(stored.startsWith('v1:')).toBe(true);
		expect(stored).not.toContain(secret);
		expect(Buffer.from(stored.slice(3), 'base64url').toString('latin1')).not.toContain(secret);
		expect(decryptSecret(stored, userId, key)).toBe(secret);
	});

	it('uses a fresh IV: encrypting twice gives different ciphertexts', () => {
		const secret = generateTotpSecret();
		expect(encryptSecret(secret, userId, key)).not.toBe(encryptSecret(secret, userId, key));
	});

	it('fails closed on a tampered ciphertext, at any position', () => {
		const stored = encryptSecret(generateTotpSecret(), userId, key);
		const blob = Buffer.from(stored.slice(3), 'base64url');
		for (const position of [0, 12, blob.length - 1]) {
			const copy = Buffer.from(blob);
			copy[position] ^= 0x01;
			expect(() => decryptSecret(`v1:${copy.toString('base64url')}`, userId, key)).toThrow(
				SecretDecryptionError
			);
		}
	});

	it('fails closed with another APP_SECRET', () => {
		const stored = encryptSecret(generateTotpSecret(), userId, key);
		const other = testConfig({ secret: 'a-completely-different-secret-0123456789abcdef' }).key(
			'totp-secret-v1'
		);
		expect(() => decryptSecret(stored, userId, other)).toThrow(SecretDecryptionError);
	});

	it('fails closed for another user id (a ciphertext copied to another row)', () => {
		const stored = encryptSecret(generateTotpSecret(), userId, key);
		expect(() => decryptSecret(stored, '0192b3a4-0000-7000-8000-000000000002', key)).toThrow(
			SecretDecryptionError
		);
	});

	it.each([
		'',
		'v1:',
		'v1:AAAA',
		'v2:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
		'plain'
	])('fails closed for malformed input %j', (stored) => {
		expect(() => decryptSecret(stored, userId, key)).toThrow(SecretDecryptionError);
	});
});
