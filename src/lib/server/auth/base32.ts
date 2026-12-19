// RFC 4648 base32 (A-Z, 2-7). TOTP secrets are exchanged in this encoding by every authenticator
// app, and the recovery codes use the same alphabet because it has no 0/O/1/I look-alikes.

export const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Encodes bytes without padding. */
export function base32Encode(bytes: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let output = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
		value &= (1 << bits) - 1;
	}
	if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	return output;
}

/**
 * Decodes base32. Ignores case, spaces, dashes and trailing '=' padding. Throws a RangeError on
 * any other character.
 */
export function base32Decode(input: string): Buffer {
	const clean = input
		.toUpperCase()
		.replace(/[\s-]+/g, '')
		.replace(/=+$/, '');
	let bits = 0;
	let value = 0;
	const bytes: number[] = [];
	for (const char of clean) {
		const index = BASE32_ALPHABET.indexOf(char);
		if (index === -1) throw new RangeError('Not a base32 string');
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			bytes.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
		value &= (1 << bits) - 1;
	}
	return Buffer.from(bytes);
}
