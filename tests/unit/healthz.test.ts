import { describe, expect, it } from 'vitest';
import { GET } from '../../src/routes/healthz/+server';

describe('GET /healthz', () => {
	const call = () => GET({} as Parameters<typeof GET>[0]) as Response;

	it('answers 200 with exactly "ok"', async () => {
		const response = call();
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ok');
	});

	it('is plain text and never cached', () => {
		const response = call();
		expect(response.headers.get('content-type')).toMatch(/^text\/plain/);
		expect(response.headers.get('cache-control')).toBe('no-store');
	});

	it('sets no cookies', () => {
		expect(call().headers.get('set-cookie')).toBeNull();
	});
});
