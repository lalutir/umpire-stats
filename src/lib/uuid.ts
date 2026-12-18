// UUID version 7 (RFC 9562): 48-bit Unix millisecond timestamp, then random bits. Ids sort by
// creation time, which keeps SQLite b-tree inserts append-mostly. Plain TypeScript with no imports
// so the same code can run in the browser later (offline entry creates ids on the device).

export type RandomBytes = (length: number) => Uint8Array;

const MAX_TIMESTAMP = 2 ** 48 - 1;
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

const defaultRandomBytes: RandomBytes = (length) =>
	globalThis.crypto.getRandomValues(new Uint8Array(length));

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** True for a lowercase, 36 character UUID v7 with the RFC variant, the shape uuidv7() returns. */
export function isUuidV7(value: unknown): value is string {
	return typeof value === 'string' && UUID_V7.test(value);
}

/**
 * Returns a lowercase, 36 character UUID v7.
 *
 * `now` (Unix milliseconds) and `random` can be injected for tests. Ids from the same millisecond
 * are unique but not ordered among themselves; ids from different milliseconds sort by time.
 */
export function uuidv7(now: number = Date.now(), random: RandomBytes = defaultRandomBytes): string {
	if (!Number.isInteger(now) || now < 0 || now > MAX_TIMESTAMP) {
		throw new RangeError(`uuidv7: timestamp must be an integer between 0 and 2^48-1, got ${now}`);
	}
	const rand = random(10);
	if (rand.length < 10) {
		throw new RangeError('uuidv7: the random source must supply 10 bytes');
	}

	// The 12 hex digits of the timestamp (6 bytes) come from toString, not bit shifts: JavaScript
	// bit operations are 32-bit. The other 10 bytes are random, copied so the caller's array is
	// left alone.
	const tail = Uint8Array.from(rand.subarray(0, 10));
	tail[0] = 0x70 | (tail[0] & 0x0f); // version 7 + 4 random bits
	tail[2] = 0x80 | (tail[2] & 0x3f); // RFC 4122 variant (10) + 6 random bits

	const hex = now.toString(16).padStart(12, '0') + Array.from(tail, (byte) => HEX[byte]).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
