import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	classify,
	isApiPath,
	loginLocation,
	PUBLIC_PATHS,
	safeRedirect,
	wantsHtml
} from '../../src/lib/server/auth/guard';
import { PAGES } from '../../src/lib/urls';

const root = resolve(import.meta.dirname, '../..');

/** The English addresses that now redirect. */
const OLD = PAGES.filter(([old, moved]) => old !== moved).map(([old]) => old);

/** The first column of the table in ADR 0004, with its backticks removed. */
function adrPaths(): string[] {
	const adr = readFileSync(resolve(root, 'docs/decisions/0004-public-routes.md'), 'utf8');
	const table = adr.match(/\| Path \| Why \|\n\| --- \| --- \|\n((?:\|.*\n)+)/)?.[1] ?? '';
	return table
		.trim()
		.split('\n')
		.map((row) => row.split('|')[1].trim().replaceAll('`', ''));
}

describe('the allow-list equals the table in ADR 0004', () => {
	it('lists the same paths, in the same order', () => {
		expect(PUBLIC_PATHS.map((entry) => entry.path)).toEqual(adrPaths());
		expect(adrPaths()).toEqual([
			'/healthz',
			'/robots.txt',
			'/manifest.webmanifest',
			'/icons/',
			'/service-worker.js',
			'/_app/',
			'/inloggen',
			'/uitloggen',
			...OLD
		]);
	});

	it('says in the ADR that /uitloggen is POST only and /instellen/totp is not public', () => {
		const adr = readFileSync(resolve(root, 'docs/decisions/0004-public-routes.md'), 'utf8');
		expect(adr).toMatch(/`\/uitloggen` \| `POST` only/);
		expect(adr).toMatch(/`\/instellen\/totp`[^\n]*needs a session/);
		expect(PUBLIC_PATHS.find((entry) => entry.path === '/uitloggen')?.methods).toEqual(['POST']);
	});

	it('has an entry in classify() for every path of the table', () => {
		const sample: Record<string, [string, string]> = {
			'/healthz': ['/healthz', 'GET'],
			'/robots.txt': ['/robots.txt', 'GET'],
			'/manifest.webmanifest': ['/manifest.webmanifest', 'GET'],
			'/icons/': ['/icons/pwa-192x192.png', 'GET'],
			'/service-worker.js': ['/service-worker.js', 'GET'],
			'/_app/': ['/_app/immutable/entry/app.abc123.js', 'GET'],
			'/inloggen': ['/inloggen', 'POST'],
			'/uitloggen': ['/uitloggen', 'POST']
		};
		for (const entry of PUBLIC_PATHS) {
			const [path, method] = sample[entry.path] ?? [entry.path.replace(':id', 'some-id'), 'GET'];
			expect(classify(path, method), entry.path).toBe(entry.kind);
		}
	});

	it('keeps static/ to public files only: the icons folder and robots.txt', () => {
		// adapter-node serves static/ before the guard runs, so a stray file would be public
		expect(readdirSync(resolve(root, 'static')).sort()).toEqual(['icons', 'robots.txt']);
	});
});

describe('classify', () => {
	it.each([
		['/healthz', 'GET', 'open'],
		['/healthz', 'HEAD', 'open'],
		['/healthz', 'POST', 'open'],
		['/robots.txt', 'GET', 'open'],
		['/manifest.webmanifest', 'GET', 'open'],
		['/service-worker.js', 'GET', 'open'],
		['/icons/icon.svg', 'GET', 'open'],
		['/icons/maskable-icon-512x512.png', 'GET', 'open'],
		['/_app/immutable/chunks/a-b_c.js', 'GET', 'open'],
		['/_app/version.json', 'GET', 'open'],
		['/inloggen', 'GET', 'session-optional'],
		['/inloggen', 'POST', 'session-optional'],
		['/uitloggen', 'POST', 'session-optional'],
		['/login', 'GET', 'redirect'],
		['/logout', 'POST', 'redirect'],
		['/settings', 'GET', 'redirect'],
		['/', 'GET', 'protected'],
		['/instellingen', 'GET', 'protected'],
		['/instellen/totp', 'GET', 'protected'],
		['/api/anything', 'POST', 'protected']
	])('%s %s is %s', (path, method, expected) => {
		expect(classify(path, method)).toBe(expected);
	});

	it.each([
		// look-alikes of the public paths
		'/loginx',
		'/login/extra',
		'/LOGIN',
		'/Login',
		'/inloggenx',
		'/inloggen/',
		'/inloggen/extra',
		'/INLOGGEN',
		'/healthz/',
		'/healthz/extra',
		'/healthzz',
		'/HEALTHZ',
		'/robots.txt/',
		'/Robots.txt',
		'/manifest.webmanifest/',
		'/manifest.webmanifest.map',
		'/Manifest.webmanifest',
		'/service-worker.js/',
		'/service-worker.jsx',
		'/service-worker.js.map',
		'/icons',
		'/icons/',
		'/icons/../settings',
		'/icons/../x',
		'/icons/a/b.png',
		'/icons/.hidden',
		'/icons/%2e%2e/x',
		'/icons/..%2fsettings',
		'/icon/icon.svg',
		'/_app',
		'/_app/',
		'/_app-x',
		'/_appx/y.js',
		'/_app/../settings',
		'/_app/a/../../settings',
		'/_app/%2e%2e/settings',
		'/_app/a%2fb.js',
		// double slashes, encodings, dots
		'//healthz',
		'//login',
		'///icons/x.png',
		'/%6cogin',
		'/health%7a',
		'/login%2f',
		'/login;x=1',
		'/.',
		'/..',
		'/login.'
	])('%s is not public (GET)', (path) => {
		expect(classify(path, 'GET')).toBe('protected');
	});

	it('does not make GET /uitloggen, PUT /uitloggen or lower-case post public', () => {
		for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'post']) {
			expect(classify('/uitloggen', method), method).toBe('protected');
		}
	});

	it('sees what the WHATWG URL parser leaves of dot segments, which is what the guard receives', () => {
		// The guard gets event.url.pathname, already normalised by the URL parser.
		expect(new URL('http://x/icons/../settings').pathname).toBe('/settings');
		expect(classify(new URL('http://x/icons/../settings').pathname, 'GET')).toBe('redirect');
		expect(new URL('http://x/_app/%2e%2e/settings').pathname).toBe('/settings');
		// an encoded slash is not decoded by the parser, and is not public either
		expect(classify(new URL('http://x/icons/..%2fsettings').pathname, 'GET')).toBe('protected');
	});
});

describe('safeRedirect', () => {
	it.each([
		['/', '/'],
		['/instellingen', '/instellingen'],
		['/settings?tab=sessions', '/instellingen?tab=sessions'],
		[
			'/matches/0192b3a4-0000-7000-8000-000000000001',
			'/wedstrijden/0192b3a4-0000-7000-8000-000000000001'
		],
		['/stats?season=2026-2027&x=%2F%2F', '/statistieken?seizoen=2026-2027&x=%2F%2F']
	])('keeps the same-site path %j', (input, expected) => {
		expect(safeRedirect(input)).toBe(expected);
	});

	it.each([
		undefined,
		null,
		'',
		'settings',
		'//evil.example/path',
		'///evil.example',
		'/\\evil.example',
		'\\\\evil.example',
		'/\\/evil.example',
		'https://evil.example/',
		'http://localhost/',
		'javascript:alert(1)',
		'data:text/html,x',
		'/ok\nSet-Cookie: x=y',
		'/ok\r\n',
		'/ok\u0000',
		'/ok\u007f',
		'/login',
		'/login?redirectTo=/settings',
		'/login/',
		'/logout',
		'/inloggen',
		'/uitloggen',
		'/' + 'a'.repeat(600)
	])('falls back to / for %j', (input) => {
		expect(safeRedirect(input)).toBe('/');
	});

	it('uses the given fallback', () => {
		expect(safeRedirect('//evil.example', '/start')).toBe('/start');
	});

	it('does not let the fragment or a protocol-relative query smuggle a host', () => {
		expect(safeRedirect('/a?next=//evil.example')).toBe('/a?next=//evil.example');
		expect(safeRedirect('/a#//evil.example')).toBe('/a');
	});
});

describe('loginLocation, wantsHtml and isApiPath', () => {
	it('sends to /inloggen, with a way back for a real page', () => {
		expect(loginLocation({ pathname: '/', search: '' })).toBe('/inloggen');
		expect(loginLocation({ pathname: '/instellingen', search: '' })).toBe(
			'/inloggen?verder=%2Finstellingen'
		);
		expect(loginLocation({ pathname: '/statistieken', search: '?seizoen=2026-2027' })).toBe(
			'/inloggen?verder=%2Fstatistieken%3Fseizoen%3D2026-2027'
		);
		expect(loginLocation({ pathname: '//evil.example', search: '' })).toBe('/inloggen');
		expect(loginLocation({ pathname: '/uitloggen', search: '' })).toBe('/inloggen');
	});

	it('wantsHtml is true for a browser navigation only', () => {
		const withAccept = (accept?: string) => ({
			headers: new Headers(accept ? { accept } : {})
		});
		expect(wantsHtml(withAccept('text/html,application/xhtml+xml,*/*;q=0.8'))).toBe(true);
		expect(wantsHtml(withAccept('application/json'))).toBe(false);
		expect(wantsHtml(withAccept('*/*'))).toBe(false);
		expect(wantsHtml(withAccept())).toBe(false);
	});

	it('isApiPath matches /api and below, not look-alikes', () => {
		expect(isApiPath('/api')).toBe(true);
		expect(isApiPath('/api/matches')).toBe(true);
		expect(isApiPath('/apix')).toBe(false);
		expect(isApiPath('/API/x')).toBe(false);
		expect(isApiPath('/settings/api')).toBe(false);
	});
});
