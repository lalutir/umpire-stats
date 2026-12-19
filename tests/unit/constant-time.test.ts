import { describe, expect, it, vi } from 'vitest';

// "Credential comparisons use constant-time functions." Timing cannot be measured reliably in a
// unit test, so this pins the two properties that make it hold: every secret comparison goes
// through crypto.timingSafeEqual, and every candidate is compared (no early exit on a match).
// The spy wraps the real function, so the results stay genuine.

const calls = vi.hoisted(() => ({ count: 0 }));

vi.mock('node:crypto', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:crypto')>();
	return {
		...actual,
		timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
			calls.count += 1;
			return actual.timingSafeEqual(a, b);
		}
	};
});

import { findRecoveryHash } from '../../src/lib/server/auth/recovery';
import { generateTotpSecret, totpCode, verifyTotp } from '../../src/lib/server/auth/totp';

function compared(run: () => unknown): number {
	calls.count = 0;
	run();
	return calls.count;
}

describe('TOTP code comparison', () => {
	const secret = generateTotpSecret();
	const now = Date.UTC(2026, 8, 12, 10, 0, 15);

	it('compares all three candidate steps whether the code is right, wrong or malformed', () => {
		const right = totpCode(secret, now);
		expect(compared(() => verifyTotp(secret, right, now, null))).toBe(3);
		expect(compared(() => verifyTotp(secret, '000000', now, null))).toBe(3);
		expect(compared(() => verifyTotp(secret, 'not-a-code', now, null))).toBe(3);
	});

	it('still compares all three when the code is a replay', () => {
		const right = totpCode(secret, now);
		expect(compared(() => verifyTotp(secret, right, now, Number.MAX_SAFE_INTEGER))).toBe(3);
	});

	it('is still correct while being observed', () => {
		const right = totpCode(secret, now);
		expect(verifyTotp(secret, right, now, null).ok).toBe(true);
		expect(verifyTotp(secret, '000000', now, null).ok).toBe(false);
	});
});

describe('recovery code comparison', () => {
	const stored = Array.from({ length: 10 }, (_, index) => String(index).repeat(64));

	it('compares every stored hash, also after the match, and finds the right index', () => {
		let found = -1;
		expect(
			compared(() => {
				found = findRecoveryHash(stored, stored[0]);
			})
		).toBe(10);
		expect(found).toBe(0);
	});

	it('compares every stored hash when nothing matches', () => {
		let found = 0;
		expect(
			compared(() => {
				found = findRecoveryHash(stored, 'a'.repeat(64));
			})
		).toBe(10);
		expect(found).toBe(-1);
	});
});
