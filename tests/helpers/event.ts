// A minimal stand-in for SvelteKit's RequestEvent, enough for the guard in handle.ts, with spies
// on everything the guard must not touch for open paths.

import type { RequestEvent } from '@sveltejs/kit';
import { vi } from 'vitest';

export const ORIGIN = 'https://knhb.example.test';

export interface FakeEventOptions {
	method?: string;
	path?: string;
	headers?: Record<string, string>;
	/** Cookie header value for the session cookie. */
	sessionCookie?: string;
	/** Form fields: the request becomes a multipart POST body (for actions). */
	form?: Record<string, string>;
	/** What the guard would have put in event.locals. */
	locals?: Partial<App.Locals>;
}

export function fakeEvent(options: FakeEventOptions = {}) {
	// Not new URL(path, ORIGIN): that would read '//host/x' as a host. The server builds it like this.
	const url = new URL(ORIGIN + (options.path ?? '/'));
	const method = options.method ?? 'GET';
	let body: BodyInit | undefined;
	if (options.form) {
		body = new FormData();
		for (const [key, value] of Object.entries(options.form)) body.append(key, value);
	} else if (method !== 'GET' && method !== 'HEAD') {
		// bytes: no content type, so not a form post (those need an Origin header)
		body = new TextEncoder().encode('x=1');
	}
	const request = new Request(url, { method, headers: options.headers, body });
	const cookies = {
		get: vi.fn((name: string) => (name === '__Host-session' ? options.sessionCookie : undefined)),
		getAll: vi.fn(() => []),
		set: vi.fn(),
		delete: vi.fn(),
		serialize: vi.fn()
	};
	const getClientAddress = vi.fn(() => '203.0.113.10');
	const event = {
		request,
		url,
		cookies,
		getClientAddress,
		locals: { level: 'anonymous', user: null, session: null, ...options.locals } as App.Locals,
		isDataRequest: false,
		route: { id: null }
	} as unknown as RequestEvent;
	return { event, cookies, getClientAddress };
}

/** A resolve() that records its calls and answers with a plain 200 page. */
export function fakeResolve() {
	return vi.fn(async () => new Response('page', { status: 200 }));
}
