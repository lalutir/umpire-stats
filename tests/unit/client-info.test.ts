import { describe, expect, it } from 'vitest';
import { clientInfo } from '../../src/lib/server/auth/client-info';

// What the login routes know about the caller. The address comes from SvelteKit's
// getClientAddress(), which adapter-node fills from X-Forwarded-For when ADDRESS_HEADER is set;
// the rate limiter and the audit log key on it, so it must never take the request down.

function event(
	getClientAddress: () => string,
	headers: Record<string, string> = {}
): Parameters<typeof clientInfo>[0] {
	return { getClientAddress, request: new Request('https://knhb.example.test/login', { headers }) };
}

describe('clientInfo', () => {
	it('takes the address from getClientAddress and the user agent from the header', () => {
		expect(clientInfo(event(() => '203.0.113.7', { 'user-agent': 'Mozilla/5.0 (Test)' }))).toEqual({
			ip: '203.0.113.7',
			userAgent: 'Mozilla/5.0 (Test)'
		});
	});

	it('does not read the address from request headers itself (a client could forge those)', () => {
		const forged = { 'x-forwarded-for': '198.51.100.99', 'x-real-ip': '198.51.100.98' };
		expect(clientInfo(event(() => '203.0.113.7', forged)).ip).toBe('203.0.113.7');
	});

	it('counts the caller as unknown when adapter-node cannot work out the address', () => {
		// adapter-node throws when ADDRESS_HEADER is configured but the header is missing
		const throwing = () => {
			throw new Error('Address header was specified but is absent from request');
		};
		expect(clientInfo(event(throwing)).ip).toBeNull();
		expect(clientInfo(event(() => '')).ip).toBeNull();
	});

	it('has no user agent when the header is missing and cuts an absurdly long one', () => {
		expect(clientInfo(event(() => '203.0.113.7')).userAgent).toBeNull();
		const long = clientInfo(event(() => '203.0.113.7', { 'user-agent': 'x'.repeat(5000) }));
		expect(long.userAgent).toHaveLength(512);
	});
});
