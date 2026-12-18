import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { handle } from '../../src/hooks.server';

// The scaffold hook is a pass-through; the auth step replaces it with the session guard (and
// replaces this test with guard tests). Until then no request may be altered or blocked.
describe('handle (scaffold placeholder)', () => {
	it('resolves the event unchanged and returns the response as is', async () => {
		const event = { url: new URL('http://localhost/') } as RequestEvent;
		const response = new Response('page', { status: 200 });
		const resolve = vi.fn().mockResolvedValue(response);

		const result = await handle({ event, resolve });

		expect(resolve).toHaveBeenCalledExactlyOnceWith(event);
		expect(result).toBe(response);
	});
});
