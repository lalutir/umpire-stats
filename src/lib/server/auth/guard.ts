// The request guard's decisions, as pure functions: which paths need no session, where to send a
// person who is not logged in, and which redirect targets are safe. handle.ts applies them.
//
// Default deny: a path is public only if it is in PUBLIC_PATHS, which mirrors the table in
// docs/decisions/0004-public-routes.md (a test keeps the two in sync). Matching is exact. Case
// variants, trailing slashes, percent-encoded look-alikes and anything with extra segments are
// NOT public.

import { legacyRedirect, MAX_REDIRECT, PAGES, toPublic } from '../../urls';

export type RouteClass =
	/** An old English address: answered with a redirect to the Dutch one, before any session. */
	| 'redirect'
	/** Served to anyone, with no cookie, database or address lookup at all. */
	| 'open'
	/** Served to anyone, but the handler looks at the session itself (the login and logout pages). */
	| 'session-optional'
	/** Needs a full session. */
	| 'protected';

export interface PublicPath {
	/** The path as written in ADR 0004. A trailing slash means a prefix. */
	path: string;
	kind: Exclude<RouteClass, 'protected'>;
	/** Methods that are public on this path; all methods when absent. */
	methods?: readonly string[];
}

export const PUBLIC_PATHS: readonly PublicPath[] = [
	{ path: '/healthz', kind: 'open' },
	{ path: '/robots.txt', kind: 'open' },
	{ path: '/manifest.webmanifest', kind: 'open' },
	{ path: '/icons/', kind: 'open' },
	{ path: '/service-worker.js', kind: 'open' },
	{ path: '/_app/', kind: 'open' },
	{ path: toPublic('/login'), kind: 'session-optional' },
	{ path: toPublic('/logout'), kind: 'session-optional', methods: ['POST'] },
	// the old addresses (':id' is one segment): a redirect, nothing else
	...PAGES.filter(([old, moved]) => old !== moved).map(([old]) => ({
		path: old,
		kind: 'redirect' as const
	}))
];

// One file name under /icons/: starts with a letter or digit, no slash, so "/icons/../x" and
// "/icons/a/b" are not public. Percent signs are not allowed either.
const ICON_FILE = /^\/icons\/[A-Za-z0-9][\w.-]*$/;
// Anything under /_app/ (built JavaScript and CSS), but never a path with a dot segment.
const APP_ASSET = /^\/_app\/[\w./-]+$/;

/** Decides how the guard treats a request. Anything not listed is 'protected'. */
export function classify(pathname: string, method: string): RouteClass {
	switch (pathname) {
		case '/healthz':
		case '/robots.txt':
		case '/manifest.webmanifest':
		case '/service-worker.js':
			return 'open';
		case toPublic('/login'):
			return 'session-optional';
		case toPublic('/logout'):
			return method === 'POST' ? 'session-optional' : 'protected';
	}
	if (ICON_FILE.test(pathname)) return 'open';
	if (APP_ASSET.test(pathname) && !pathname.split('/').some((s) => s === '..' || s === '.')) {
		return 'open';
	}
	if (legacyRedirect({ pathname, search: '' }) !== null) return 'redirect';
	return 'protected';
}

const PLACEHOLDER_ORIGIN = 'http://redirect-check.invalid';

function hasControlCharacter(value: string): boolean {
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) return true;
	}
	return false;
}

/**
 * A post-login redirect target that stays on this site: a single leading slash (so not "//host"),
 * no backslash (browsers treat it as a slash), no control characters, and not the login or logout
 * page itself. Anything else becomes `fallback`. Returns path + query, in the Dutch names.
 */
export function safeRedirect(target: string | null | undefined, fallback = '/'): string {
	if (!target || target.length > MAX_REDIRECT) return fallback;
	if (!target.startsWith('/') || target.startsWith('//')) return fallback;
	if (target.includes('\\') || hasControlCharacter(target)) return fallback;
	let parsed: URL;
	try {
		parsed = new URL(target, PLACEHOLDER_ORIGIN);
	} catch {
		return fallback;
	}
	if (parsed.origin !== PLACEHOLDER_ORIGIN || parsed.pathname.startsWith('//')) return fallback;
	if (/^\/(login|logout|inloggen|uitloggen)(\/|$)/.test(parsed.pathname)) return fallback;
	return toPublic(parsed.pathname + parsed.search);
}

/** True for a browser navigation (it asks for HTML), as opposed to a fetch for data. */
export function wantsHtml(request: Pick<Request, 'headers'>): boolean {
	return (request.headers.get('accept') ?? '').includes('text/html');
}

export function isApiPath(pathname: string): boolean {
	return pathname === '/api' || pathname.startsWith('/api/');
}

/** The login page, carrying `back` (already safe, see safeRedirect) as the way back unless it is "/". */
export function loginUrlFor(back: string): string {
	return toPublic(back === '/' ? '/login' : `/login?redirectTo=${encodeURIComponent(back)}`);
}

/** Where to send a person who must log in first: the login page, remembering a safe way back. */
export function loginLocation(url: Pick<URL, 'pathname' | 'search'>): string {
	return loginUrlFor(safeRedirect(url.pathname + url.search));
}
