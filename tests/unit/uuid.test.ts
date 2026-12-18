import { describe, expect, it } from 'vitest';
import { isUuidV7, uuidv7 } from '../../src/lib/uuid';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const zeros = (length: number) => new Uint8Array(length);
const ones = (length: number) => new Uint8Array(length).fill(0xff);

describe('uuidv7', () => {
	it('returns a lowercase 36 character UUID with version 7 and the RFC variant', () => {
		for (let i = 0; i < 200; i++) {
			const id = uuidv7();
			expect(id).toHaveLength(36);
			expect(id).toBe(id.toLowerCase());
			expect(id).toMatch(UUID_V7);
		}
	});

	it('encodes the millisecond timestamp in the first 48 bits (known vector)', () => {
		// 0x0123456789ab ms with all-zero random bytes
		expect(uuidv7(0x0123456789ab, zeros)).toBe('01234567-89ab-7000-8000-000000000000');
	});

	it('keeps the version and variant bits when the random bytes are all ones', () => {
		expect(uuidv7(0, ones)).toBe('00000000-0000-7fff-bfff-ffffffffffff');
		expect(uuidv7(2 ** 48 - 1, ones)).toBe('ffffffff-ffff-7fff-bfff-ffffffffffff');
	});

	it('sorts by creation time across milliseconds, also as plain strings', () => {
		const ids = [1_000, 1_001, 1_500, 70_000, 2 ** 40, 2 ** 47].map((now) => uuidv7(now));
		expect([...ids].sort()).toEqual(ids);
	});

	it('uses the current time by default', () => {
		const before = Date.now();
		const id = uuidv7();
		const after = Date.now();
		const timestamp = parseInt(id.replaceAll('-', '').slice(0, 12), 16);
		expect(timestamp).toBeGreaterThanOrEqual(before);
		expect(timestamp).toBeLessThanOrEqual(after);
	});

	it('has no collisions in 10,000 ids from the same millisecond', () => {
		const ids = new Set<string>();
		for (let i = 0; i < 10_000; i++) ids.add(uuidv7(1_700_000_000_000));
		expect(ids.size).toBe(10_000);
	});

	it('throws a RangeError for an invalid timestamp', () => {
		for (const bad of [-1, 1.5, Number.NaN, Infinity, 2 ** 48]) {
			expect(() => uuidv7(bad), String(bad)).toThrow(RangeError);
		}
	});

	it('throws a RangeError when the random source is too short', () => {
		expect(() => uuidv7(1, () => new Uint8Array(3))).toThrow(RangeError);
	});
});

describe('isUuidV7', () => {
	it('accepts what uuidv7 returns', () => {
		for (let i = 0; i < 100; i++) expect(isUuidV7(uuidv7())).toBe(true);
		expect(isUuidV7(uuidv7(0, ones))).toBe(true);
	});

	it.each([
		'',
		'abc',
		'01234567-89ab-7000-8000-00000000000', // one character short
		'01234567-89ab-7000-8000-0000000000000', // one character long
		'01234567-89ab-4000-8000-000000000000', // version 4
		'01234567-89ab-7000-c000-000000000000', // not the RFC variant
		'01234567-89AB-7000-8000-000000000000', // upper case
		'01234567-89ab-7000-8000-00000000000g', // not hex
		' 01234567-89ab-7000-8000-000000000000',
		'01234567-89ab-7000-8000-000000000000\n'
	])('rejects %j', (value) => {
		expect(isUuidV7(value)).toBe(false);
	});

	it('rejects values that are not strings', () => {
		for (const value of [null, undefined, 7, {}, ['01234567-89ab-7000-8000-000000000000']]) {
			expect(isUuidV7(value)).toBe(false);
		}
	});
});
