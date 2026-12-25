import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodySizeLimit, createHandle, MAX_ANONYMOUS_BODY } from '../../src/lib/server/auth/handle';
import { nl } from '../../src/lib/i18n/nl';
import { issueSession } from '../../src/lib/server/auth/session';
import { fakeEvent, fakeResolve, ORIGIN, type FakeEventOptions } from '../helpers/event';
import { createTestAuth, seedUser, type TestAuth } from '../helpers/auth';

let a: TestAuth;
const getContext = vi.fn(() => a.ctx);
beforeEach(() => {
	a = createTestAuth();
	getContext.mockClear();
});
afterEach(() => a.close());

const HTML = { accept: 'text/html,application/xhtml+xml' };

async function run(options: FakeEventOptions) {
	const handle = createHandle(getContext);
	const resolve = fakeResolve();
	const fake = fakeEvent(options);
	const response = await handle({ event: fake.event, resolve });
	return { response, resolve, getContext, ...fake };
}

/** A session cookie value for a user, at the given level. */
async function cookieFor(level: 'full' | 'enrol' | 'pending') {
	const seeded = await seedUser(a.ctx, { totp: level !== 'enrol' });
	const issued = issueSession(a.ctx.db, a.clock(), {
		userId: seeded.user.id,
		state: level === 'full' ? 'active' : 'pending',
		deviceLabel: null
	});
	return { ...seeded, token: issued.token };
}

describe('open paths', () => {
	it.each([
		['GET', '/healthz'],
		['HEAD', '/healthz'],
		['POST', '/healthz'],
		['GET', '/robots.txt'],
		['GET', '/manifest.webmanifest'],
		['GET', '/icons/pwa-192x192.png'],
		['GET', '/service-worker.js'],
		['GET', '/_app/immutable/entry/start.js']
	])(
		'%s %s is resolved untouched: no cookie, database or client address lookup',
		async (method, path) => {
			const result = await run({ method, path, sessionCookie: 'x'.repeat(43) });
			expect(result.resolve).toHaveBeenCalledTimes(1);
			expect(result.response.status).toBe(200);
			expect(result.cookies.get).not.toHaveBeenCalled();
			expect(result.cookies.set).not.toHaveBeenCalled();
			expect(result.getClientAddress).not.toHaveBeenCalled();
			expect(result.getContext).not.toHaveBeenCalled();
		}
	);

	it('does not add cookies or no-store of its own to /healthz', async () => {
		const { response } = await run({ path: '/healthz' });
		expect(response.headers.get('set-cookie')).toBeNull();
		expect(response.headers.get('cache-control')).toBeNull();
	});

	it('ignores a foreign Origin on an open path (nothing there changes state)', async () => {
		const { resolve } = await run({
			method: 'POST',
			path: '/healthz',
			headers: { origin: 'https://evil.example' }
		});
		expect(resolve).toHaveBeenCalledTimes(1);
	});
});

describe('not logged in', () => {
	it('redirects an HTML navigation to /login with 303, remembering the page, and never resolves', async () => {
		const home = await run({ path: '/', headers: HTML });
		expect(home.response.status).toBe(303);
		expect(home.response.headers.get('location')).toBe('/inloggen');
		expect(home.resolve).not.toHaveBeenCalled();

		const settings = await run({ path: '/instellingen?tab=1', headers: HTML });
		expect(settings.response.headers.get('location')).toBe(
			'/inloggen?verder=%2Finstellingen%3Ftab%3D1'
		);
		expect(settings.response.headers.get('cache-control')).toBe('no-store');
	});

	it('answers 401 text for non-HTML requests and for anything under /api', async () => {
		for (const options of [
			{ path: '/instellingen', headers: { accept: 'application/json' } },
			{ path: '/instellingen' },
			{ path: '/api/matches', headers: HTML },
			{ path: '/api', headers: HTML },
			{ method: 'POST', path: '/instellingen', headers: HTML },
			{ method: 'DELETE', path: '/anything' },
			{ method: 'OPTIONS', path: '/instellingen' },
			{ method: 'GET', path: '/uitloggen', headers: { accept: 'application/json' } }
		]) {
			const { response, resolve } = await run(options);
			expect(response.status, JSON.stringify(options)).toBe(401);
			expect(response.headers.get('content-type')).toMatch(/^text\/plain/);
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(response.headers.get('content-language')).toBe('nl');
			expect(await response.text()).toBe(nl.error.responses.unauthorized);
			expect(resolve).not.toHaveBeenCalled();
		}
	});

	it('treats a //double-slash path like any other protected path, without an open redirect', async () => {
		const { response, resolve } = await run({ path: '//evil.example/x', headers: HTML });
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('/inloggen');
		expect(resolve).not.toHaveBeenCalled();
	});

	it('does not look up a session without a cookie, and treats a bad token as no session', async () => {
		const none = await run({ path: '/', headers: HTML });
		expect(none.getContext).not.toHaveBeenCalled();
		const bad = await run({ path: '/', headers: HTML, sessionCookie: 'not-a-token' });
		expect(bad.response.status).toBe(303);
		const unknown = await run({ path: '/', headers: HTML, sessionCookie: 'A'.repeat(43) });
		expect(unknown.response.status).toBe(303);
		expect(unknown.resolve).not.toHaveBeenCalled();
	});

	it('never sets cookies and never reads the client address while denying', async () => {
		const { cookies, getClientAddress } = await run({ path: '/', headers: HTML });
		expect(cookies.set).not.toHaveBeenCalled();
		expect(getClientAddress).not.toHaveBeenCalled();
	});
});

describe('login and logout routes', () => {
	it('serves /login to anyone, with no-store, and puts the session level in locals', async () => {
		const anonymous = await run({ path: '/inloggen', headers: HTML });
		expect(anonymous.resolve).toHaveBeenCalledTimes(1);
		expect(anonymous.response.status).toBe(200);
		expect(anonymous.response.headers.get('cache-control')).toBe('no-store');
		expect(anonymous.event.locals).toMatchObject({ level: 'anonymous', user: null, session: null });

		const { token, email } = await cookieFor('full');
		const full = await run({ path: '/inloggen', sessionCookie: token });
		expect(full.event.locals.level).toBe('full');
		expect(full.event.locals.user?.email).toBe(email);
	});

	it('serves POST /logout in every session state, but not GET /logout', async () => {
		for (const level of ['full', 'enrol', 'pending'] as const) {
			const { token } = await cookieFor(level);
			const post = await run({ method: 'POST', path: '/uitloggen', sessionCookie: token });
			expect(post.resolve, level).toHaveBeenCalledTimes(1);
			// GET /logout is not public: without a full session it never reaches a handler (a full
			// session reaches SvelteKit, which has no GET handler there and answers 405; see the e2e test)
			if (level !== 'full') {
				const get = await run({ path: '/uitloggen', headers: HTML, sessionCookie: token });
				expect(get.resolve, level).not.toHaveBeenCalled();
			}
		}
		const anonymous = await run({ method: 'POST', path: '/uitloggen' });
		expect(anonymous.resolve).toHaveBeenCalledTimes(1);
		const anonymousGet = await run({ path: '/uitloggen', headers: HTML });
		expect(anonymousGet.resolve).not.toHaveBeenCalled();
	});
});

describe('CSRF: the Origin header on state-changing requests', () => {
	it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
		'refuses a foreign Origin on %s with 403',
		async (method) => {
			const { token } = await cookieFor('full');
			for (const path of ['/inloggen', '/uitloggen', '/instellingen']) {
				const result = await run({
					method,
					path,
					headers: { origin: 'https://evil.example' },
					sessionCookie: token
				});
				expect(result.response.status, `${method} ${path}`).toBe(403);
				expect(result.resolve).not.toHaveBeenCalled();
			}
		}
	);

	it("refuses the opaque Origin 'null' (sandboxed frames, some redirects)", async () => {
		const result = await run({ method: 'POST', path: '/inloggen', headers: { origin: 'null' } });
		expect(result.response.status).toBe(403);
		expect(result.resolve).not.toHaveBeenCalled();
	});

	it('refuses an origin that differs only by scheme, port or sub-domain', async () => {
		for (const origin of [
			'http://knhb.example.test',
			'https://knhb.example.test:8443',
			'https://sub.knhb.example.test',
			'https://knhb.example.test.evil.example'
		]) {
			const result = await run({ method: 'POST', path: '/inloggen', headers: { origin } });
			expect(result.response.status, origin).toBe(403);
		}
	});

	it('lets the same Origin through, and a request without Origin falls through to the session check', async () => {
		const same = await run({ method: 'POST', path: '/inloggen', headers: { origin: ORIGIN } });
		expect(same.resolve).toHaveBeenCalledTimes(1);
		const none = await run({ method: 'POST', path: '/inloggen' });
		expect(none.resolve).toHaveBeenCalledTimes(1);
		// a protected path without Origin: 401 from the session check, not 403
		const protectedPath = await run({ method: 'POST', path: '/instellingen' });
		expect(protectedPath.response.status).toBe(401);
	});

	it('does not check Origin on GET', async () => {
		const { token } = await cookieFor('full');
		const result = await run({
			path: '/instellingen',
			headers: { origin: 'https://evil.example' },
			sessionCookie: token
		});
		expect(result.resolve).toHaveBeenCalledTimes(1);
	});
});

describe('a full session', () => {
	it('is resolved with no-store and its user in locals', async () => {
		const { token, email } = await cookieFor('full');
		const { response, resolve, event } = await run({
			path: '/instellingen',
			headers: HTML,
			sessionCookie: token
		});
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(event.locals.user?.email).toBe(email);
		expect(event.locals.session?.state).toBe('active');
	});

	it('answers 404 for a path that starts with // (SvelteKit advisory GHSA-pfhg-q3qv-9q6r)', async () => {
		const { token } = await cookieFor('full');
		const { response, resolve } = await run({ path: '//evil.example/x', sessionCookie: token });
		expect(response.status).toBe(404);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('needs Origin and X-Requested-With: fetch for state-changing /api requests', async () => {
		const { token } = await cookieFor('full');
		const fine = { origin: ORIGIN, 'x-requested-with': 'fetch' };
		for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
			const ok = await run({ method, path: '/api/matches', headers: fine, sessionCookie: token });
			expect(ok.resolve, method).toHaveBeenCalledTimes(1);

			const noHeader = await run({
				method,
				path: '/api/matches',
				headers: { origin: ORIGIN },
				sessionCookie: token
			});
			expect(noHeader.response.status, `${method} without header`).toBe(403);

			const wrongHeader = await run({
				method,
				path: '/api/matches',
				headers: { origin: ORIGIN, 'x-requested-with': 'XMLHttpRequest' },
				sessionCookie: token
			});
			expect(wrongHeader.response.status).toBe(403);

			const noOrigin = await run({
				method,
				path: '/api/matches',
				headers: { 'x-requested-with': 'fetch' },
				sessionCookie: token
			});
			expect(noOrigin.response.status, `${method} without Origin`).toBe(403);
			expect(noOrigin.resolve).not.toHaveBeenCalled();
		}
	});

	it('lets GET under /api through without the custom header', async () => {
		const { token } = await cookieFor('full');
		const result = await run({ path: '/api/matches', sessionCookie: token });
		expect(result.resolve).toHaveBeenCalledTimes(1);
	});

	it('a revoked or expired cookie is anonymous again', async () => {
		const { token } = await cookieFor('full');
		a.clock.advance(31 * 24 * 60 * 60_000);
		const result = await run({ path: '/instellingen', headers: HTML, sessionCookie: token });
		expect(result.response.status).toBe(303);
		expect(result.resolve).not.toHaveBeenCalled();
	});
});

describe('a session that is not complete yet', () => {
	it('TOTP setup pending (enrol): only /setup/totp, /login and /logout; the rest goes to /setup/totp', async () => {
		const { token } = await cookieFor('enrol');
		const setup = await run({ path: '/instellen/totp', headers: HTML, sessionCookie: token });
		expect(setup.resolve).toHaveBeenCalledTimes(1);
		expect(setup.response.headers.get('cache-control')).toBe('no-store');
		const confirm = await run({ method: 'POST', path: '/instellen/totp', sessionCookie: token });
		expect(confirm.resolve).toHaveBeenCalledTimes(1);

		for (const path of ['/', '/instellingen', '/wedstrijden', '/statistieken']) {
			const other = await run({ path, headers: HTML, sessionCookie: token });
			expect(other.response.status, path).toBe(303);
			expect(other.response.headers.get('location'), path).toBe('/instellen/totp');
			expect(other.resolve).not.toHaveBeenCalled();
		}
		const api = await run({ method: 'POST', path: '/api/matches', sessionCookie: token });
		expect(api.response.status).toBe(401);
		const login = await run({ path: '/inloggen', headers: HTML, sessionCookie: token });
		expect(login.resolve).toHaveBeenCalledTimes(1);
	});

	it('second factor pending (pending): only /login and /logout, never the app or /setup/totp', async () => {
		const { token } = await cookieFor('pending');
		for (const path of ['/', '/instellingen', '/instellen/totp']) {
			const result = await run({ path, headers: HTML, sessionCookie: token });
			expect(result.response.status, path).toBe(303);
			expect(result.resolve).not.toHaveBeenCalled();
		}
		const settings = await run({ path: '/instellingen', headers: HTML, sessionCookie: token });
		expect(settings.response.headers.get('location')).toBe('/inloggen?verder=%2Finstellingen');
		const login = await run({ path: '/inloggen', headers: HTML, sessionCookie: token });
		expect(login.resolve).toHaveBeenCalledTimes(1);
		expect(login.event.locals.level).toBe('pending');
	});
});

describe('failing closed', () => {
	it('lets an error from the session lookup surface instead of serving the page', async () => {
		const handle = createHandle(() => {
			throw new Error('auth context is not initialised');
		});
		const resolve = fakeResolve();
		const { event } = fakeEvent({
			path: '/instellingen',
			headers: HTML,
			sessionCookie: 'A'.repeat(43)
		});
		await expect(handle({ event, resolve })).rejects.toThrow('not initialised');
		expect(resolve).not.toHaveBeenCalled();
	});
});

describe('X-Robots-Tag', () => {
	const tag = (response: Response) => response.headers.get('x-robots-tag');

	it('is on resolved, redirected and refused responses', async () => {
		const { token } = await cookieFor('full');
		const cases: [FakeEventOptions, number][] = [
			[{ path: '/healthz' }, 200],
			[{ path: '/inloggen' }, 200],
			[{ path: '/', headers: HTML }, 303],
			[{ path: '/instellingen' }, 401],
			[{ method: 'POST', path: '/inloggen', headers: { origin: 'https://evil.example' } }, 403],
			[{ path: '//evil.example/x', sessionCookie: token }, 404],
			[{ path: '/instellingen', sessionCookie: token }, 200]
		];
		for (const [options, status] of cases) {
			const { response } = await run(options);
			expect(response.status, options.path).toBe(status);
			expect(tag(response), options.path).toBe('noindex, nofollow');
		}
	});

	it('is added to a response whose headers are immutable', async () => {
		const handle = createHandle(getContext);
		const { event } = fakeEvent({ path: '/healthz' });
		const response = await handle({
			event,
			resolve: async () => Response.redirect(`${ORIGIN}/elsewhere`, 303)
		});
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe(`${ORIGIN}/elsewhere`);
		expect(tag(response)).toBe('noindex, nofollow');
	});
});

describe('the size of a body anyone may send', () => {
	const tooBig = { 'content-length': String(MAX_ANONYMOUS_BODY + 1) };

	it.each(['/inloggen', '/uitloggen'])(
		'refuses an oversized or undeclared POST %s with 413, unread and unresolved',
		async (path) => {
			for (const headers of [tooBig, { 'transfer-encoding': 'chunked' }]) {
				const result = await run({
					method: 'POST',
					path,
					headers,
					sessionCookie: 'A'.repeat(43)
				});
				expect(result.response.status, JSON.stringify(headers)).toBe(413);
				expect(await result.response.text()).toBe(nl.error.responses.tooLarge);
				expect(result.event.request.bodyUsed).toBe(false);
				expect(result.resolve).not.toHaveBeenCalled();
				expect(result.getContext).not.toHaveBeenCalled();
			}
		}
	);

	it('lets a body of the limit and a bodyless logout through', async () => {
		const atLimit = await run({
			method: 'POST',
			path: '/inloggen',
			headers: { 'content-length': String(MAX_ANONYMOUS_BODY) }
		});
		expect(atLimit.resolve).toHaveBeenCalledTimes(1);
		const logout = await run({
			method: 'POST',
			path: '/uitloggen',
			headers: { 'content-length': '0' }
		});
		expect(logout.resolve).toHaveBeenCalledTimes(1);
	});

	it('does not limit uploads by a full session', async () => {
		const { token } = await cookieFor('full');
		const result = await run({
			method: 'POST',
			path: '/importeren',
			headers: tooBig,
			sessionCookie: token
		});
		expect(result.resolve).toHaveBeenCalledTimes(1);
	});
});

describe('old English addresses', () => {
	it.each(['GET', 'HEAD', 'POST', 'PUT', 'DELETE'])(
		'answers %s with a 308 to the Dutch address, without resolving or reading the body',
		async (method) => {
			const { response, resolve, event } = await run({
				method,
				path: '/matches?season=2026-2027&scope=national'
			});
			expect(response.status).toBe(308);
			expect(response.headers.get('location')).toBe(
				'/wedstrijden?seizoen=2026-2027&niveau=landelijk'
			);
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(resolve).not.toHaveBeenCalled();
			expect(event.request.bodyUsed).toBe(false);
		}
	);

	it.each([
		'/login?redirectTo=//evil.example',
		'/login?redirectTo=https%3A%2F%2Fevil.example',
		'/matches?partner=//evil.example',
		'/matches//evil.example',
		'//evil.example/matches',
		'/matches/%2F%2Fevil.example'
	])('never redirects %s off the site', async (path) => {
		const { response } = await run({ path, headers: HTML });
		const location = response.headers.get('location');
		if (location !== null) {
			expect(new URL(location, ORIGIN).origin).toBe(ORIGIN);
			expect(location).not.toMatch(/^\/[\\/]/);
		}
	});
});

describe('form posts from another site', () => {
	const form = { 'content-type': 'application/x-www-form-urlencoded' };

	it.each(['/inloggen?/wachtwoord', '/healthz', '/wedstrijden/nieuw', '/matches'])(
		'refuses %s in Dutch without an Origin or with a foreign one',
		async (path) => {
			for (const headers of [form, { ...form, origin: 'https://evil.example' }]) {
				const { response, resolve } = await run({ method: 'POST', path, headers });
				expect(response.status).toBe(403);
				expect(await response.text()).toBe(nl.error.responses.forbidden);
				expect(resolve).not.toHaveBeenCalled();
			}
		}
	);

	it('lets the same Origin through', async () => {
		const { resolve } = await run({
			method: 'POST',
			path: '/inloggen?/wachtwoord',
			headers: { ...form, origin: ORIGIN }
		});
		expect(resolve).toHaveBeenCalledTimes(1);
	});
});

describe('the declared body limit, and vite dev', () => {
	it.each([
		[undefined, 512 * 1024],
		['1000', 1000],
		['2K', 2048],
		['12m', 12 * 1024 ** 2],
		['1G', 1024 ** 3]
	])('reads BODY_SIZE_LIMIT %s as adapter-node does', (value, bytes) => {
		expect(bodySizeLimit(value)).toBe(bytes);
	});

	const post = {
		method: 'POST',
		path: '/inloggen',
		headers: {
			origin: ORIGIN,
			'content-type': 'application/x-www-form-urlencoded',
			'content-length': '2001'
		}
	};

	it('refuses a declared body over the limit in Dutch, for open paths too', async () => {
		for (const path of ['/inloggen', '/healthz']) {
			const resolve = fakeResolve();
			const handle = createHandle(getContext, { bodyLimit: 2000 });
			const response = await handle({ event: fakeEvent({ ...post, path }).event, resolve });
			expect(response.status).toBe(413);
			expect(await response.text()).toBe(nl.error.responses.tooLarge);
			expect(resolve).not.toHaveBeenCalled();
		}
	});

	it('checks neither the form origin nor the limit in vite dev', async () => {
		const resolve = fakeResolve();
		const handle = createHandle(getContext, { dev: true });
		const headers = { 'content-type': 'application/x-www-form-urlencoded' };
		await handle({
			event: fakeEvent({ method: 'POST', path: '/healthz', headers }).event,
			resolve
		});
		expect(resolve).toHaveBeenCalledTimes(1);
	});
});
