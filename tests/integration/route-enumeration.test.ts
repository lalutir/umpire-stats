import { readdirSync } from 'node:fs';
import { join, relative, resolve as resolvePath, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_PATHS } from '../../src/lib/server/auth/guard';
import { createHandle } from '../../src/lib/server/auth/handle';
import { toPublic } from '../../src/lib/urls';
import { fakeEvent, fakeResolve } from '../helpers/event';

const routesDir = resolvePath(import.meta.dirname, '../../src/routes');
const ROUTE_FILES = new Set([
	'+page.svelte',
	'+page.server.ts',
	'+page.ts',
	'+server.ts',
	'+server.js',
	'+page.js',
	'+page.server.js'
]);
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

/** Every directory under src/routes that holds a route file, as a URL path with dummy parameters. */
function discoverRoutes(): { dir: string; path: string }[] {
	const found = new Map<string, string>();
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (ROUTE_FILES.has(entry.name)) found.set(dir, toUrlPath(dir));
		}
	};
	walk(routesDir);
	return [...found.entries()].map(([dir, path]) => ({ dir: relative(routesDir, dir), path }));
}

function toUrlPath(dir: string): string {
	const segments = relative(routesDir, dir)
		.split(sep)
		.filter(Boolean)
		.filter((segment) => !/^\(.*\)$/.test(segment)) // route groups are not part of the URL
		.map((segment) =>
			/^\[\.\.\..+\]$/.test(segment)
				? 'some/rest/path' // [...rest]
				: /^\[\[.+\]\]$/.test(segment) || /^\[.+\]$/.test(segment)
					? 'dummy-value' // [param] and [[optional]]
					: segment
		);
	return '/' + segments.join('/');
}

const routes = discoverRoutes();

const HTML = { accept: 'text/html,application/xhtml+xml' };

/** Runs one request without any session through the real handle. */
async function probe(method: string, path: string, accept = false) {
	const resolve = fakeResolve();
	const handle = createHandle(() => {
		// With no cookie the guard must not even look the session up.
		throw new Error('the auth context was read for a request without a session');
	});
	const { event } = fakeEvent({ method, path, headers: accept ? HTML : undefined });
	const response = await handle({ event, resolve });
	return { response, resolve };
}

/** Is this method on this path in the ADR 0004 allow-list? */
function allowListed(path: string, method: string): boolean {
	return PUBLIC_PATHS.some(
		(entry) =>
			entry.kind !== 'redirect' &&
			!entry.path.endsWith('/') &&
			entry.path === path &&
			(!entry.methods || entry.methods.includes(method))
	);
}

describe('route enumeration: every route is rejected without a session unless allow-listed', () => {
	it('finds the routes of the app (so the walk itself works)', () => {
		const paths = routes.map((route) => route.path).sort();
		expect(paths).toEqual(
			expect.arrayContaining(['/', '/healthz', '/login', '/logout', '/settings', '/setup/totp'])
		);
		// route groups are stripped, so (app)/settings is /settings
		expect(paths).not.toContain('/(app)/settings');
	});

	it('finds the routes of the Excel importer, the bulk edit and the match form, so they are probed below too', () => {
		const paths = routes.map((route) => route.path);
		for (const wanted of [
			'/import/excel',
			'/import/excel/dummy-value',
			'/import/excel/dummy-value/report',
			'/import/refassist',
			'/import/refassist/dummy-value',
			'/import/report',
			'/import/report/dummy-value',
			'/competitions/split',
			'/matches/bulk',
			'/api/outbox',
			'/matches',
			'/matches/new',
			'/matches/dummy-value',
			'/matches/dummy-value/edit',
			'/feedback',
			'/feedback/new',
			'/feedback/dummy-value',
			'/report',
			'/stats',
			'/stats/dummy-value',
			'/stats/colleagues/dummy-value',
			'/seasons',
			'/competitions',
			'/competitions/dummy-value',
			'/teams',
			'/venues',
			'/tournaments',
			'/tournaments/dummy-value',
			'/tournaments/suggestions',
			'/export',
			'/export/download'
		]) {
			expect(paths).toContain(wanted);
			// None of them is on the public allow-list, whatever the method.
			for (const method of METHODS)
				expect(allowListed(wanted, method), `${method} ${wanted}`).toBe(false);
		}
	});

	for (const route of routes) {
		for (const method of METHODS) {
			const path = toPublic(route.path);
			it(`${method} ${path} (${route.dir || 'root'})`, async () => {
				const { response, resolve } = await probe(method, path, method === 'GET');
				if (allowListed(path, method)) {
					expect(resolve, 'an allow-listed route must reach its handler').toHaveBeenCalledTimes(1);
					return;
				}
				// Not allow-listed: never reaches SvelteKit's handler, always refused.
				expect(resolve).not.toHaveBeenCalled();
				// The API is never redirected to a page.
				if (method === 'GET' && !path.startsWith('/api/')) {
					expect(response.status).toBe(303);
					expect(response.headers.get('location')).toMatch(/^\/inloggen/);
				} else {
					expect(response.status).toBe(401);
				}
			});
		}
	}

	it('only redirects the old English address of a page that moved', async () => {
		const moved = routes.filter((route) => toPublic(route.path) !== route.path);
		expect(moved.length).toBeGreaterThan(20);
		for (const route of moved) {
			// an unknown stats view is not an old address
			if (route.path === '/stats/dummy-value') continue;
			for (const method of METHODS) {
				const { response, resolve } = await probe(method, route.path);
				expect(response.status, `${method} ${route.path}`).toBe(308);
				expect(response.headers.get('location')).toBe(toPublic(route.path));
				expect(resolve).not.toHaveBeenCalled();
			}
		}
	});

	it('the routes that exist and are public are exactly /healthz, /inloggen and POST /uitloggen', () => {
		const publicRoutes = routes
			.flatMap((route) => METHODS.map((method) => ({ path: toPublic(route.path), method })))
			.filter(({ path, method }) => allowListed(path, method))
			.map(({ path, method }) =>
				method === 'POST' && path === '/uitloggen' ? 'POST /uitloggen' : path
			);
		expect([...new Set(publicRoutes)].sort()).toEqual(['/healthz', '/inloggen', 'POST /uitloggen']);
	});
});

describe('route enumeration: paths that are not routes are rejected too', () => {
	const extra = [
		'/does-not-exist',
		'/api',
		'/api/matches',
		'/api/anything/at/all',
		'//evil.example/path',
		'///x',
		'/login/extra',
		'/loginx',
		'/inloggen/extra',
		'/instellingen/',
		'/LOGIN',
		'/healthz/extra',
		'/icons/../settings',
		'/_app-x/y.js',
		'/settings/',
		'/%2e%2e/settings',
		'/..;/settings'
	];

	for (const path of extra) {
		for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
			it(`${method} ${path}`, async () => {
				// The URL parser may normalise the path; whatever it becomes must be refused unless
				// it normalises onto an open path (which is public by design).
				const normalised = new URL('https://knhb.example.test' + path).pathname;
				const { response, resolve } = await probe(method, path, method === 'GET');
				if (allowListed(normalised, method)) return;
				expect(resolve).not.toHaveBeenCalled();
				// an old address is redirected, on this site only
				if (response.status === 308) {
					expect(response.headers.get('location')).toMatch(/^\/(?!\/)/);
					return;
				}
				// a browser navigation is redirected to the login page; /api always answers 401
				const api = normalised === '/api' || normalised.startsWith('/api/');
				expect(response.status).toBe(method === 'GET' && !api ? 303 : 401);
			});
		}
	}

	it('a //double-slash path never produces a redirect off the site', async () => {
		const { response } = await probe('GET', '//evil.example/x', true);
		expect(response.headers.get('location')).toBe('/inloggen');
	});

	it('a non-HTML request to a page gets 401, not a redirect', async () => {
		const { response } = await probe('GET', '/instellingen');
		expect(response.status).toBe(401);
		expect(response.headers.get('location')).toBeNull();
	});
});
