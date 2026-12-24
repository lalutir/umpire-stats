// The single default-deny request guard (SvelteKit `handle`). Order of decisions:
//
//   1. open paths (healthz, manifest, icons, service worker, /_app) are resolved untouched: no
//      cookie, database or client-address access.
//   2. CSRF: a state-changing request whose Origin header is present and is not exactly this
//      site's origin is refused (403). A request without Origin falls through to the session
//      check, where it needs a session anyway.
//   3. the session cookie is resolved into event.locals (level anonymous | pending | enrol | full).
//   4. the login and logout routes are served to anyone, with no-store.
//   5. everything else needs a full session. Not logged in: a 303 to /login for HTML navigations,
//      401 otherwise (also for /api). A session that still needs its second factor can reach
//      /login and /logout only; one that still needs TOTP setup can reach /setup/totp, /login and
//      /logout only.
//   6. a full session: paths starting with "//" are 404 (SvelteKit advisory GHSA-pfhg-q3qv-9q6r);
//      state-changing /api requests need the same Origin and an X-Requested-With: fetch header.
//
// Before the session is looked up, a login or logout post with a body above MAX_ANONYMOUS_BODY
// bytes (or of undeclared length) is refused (413): anyone can send one, and BODY_SIZE_LIMIT is
// sized for the imports.
//
// Every response that leaves this hook carries X-Robots-Tag, so it does not depend on Caddy.
//
// Responses made here (redirects, 401, 403) are built by hand: SvelteKit only adds cookies set
// through event.cookies to responses that come from resolve(), so nothing here sets a cookie.

import type { Handle } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import type { AuthContext } from './context';
import { classify, isApiPath, loginLocation, wantsHtml } from './guard';
import { resolveSession, SESSION_COOKIE_NAME, type SessionLevel } from './session';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Paths a person who still has to set up TOTP may use (besides /login and /logout). */
const ENROL_PATHS = new Set(['/setup/totp']);

/** Far above any login form; the largest field there is a 256-character password. */
export const MAX_ANONYMOUS_BODY = 16 * 1024;

/** A refusal as plain Dutch text, never cached. */
export function refusal(status: number, body: string): Response {
	return new Response(body, {
		status,
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'content-language': 'nl',
			'cache-control': 'no-store'
		}
	});
}

/** Sets a header, also on a response whose headers are immutable. */
function setHeader(response: Response, name: string, value: string): Response {
	try {
		response.headers.set(name, value);
		return response;
	} catch {
		const copy = new Response(response.body, response);
		copy.headers.set(name, value);
		return copy;
	}
}

function noStore(response: Response): Response {
	return setHeader(response, 'cache-control', 'no-store');
}

/** A chunked body declares no length; browsers always send Content-Length with a form. */
function tooLarge(headers: Headers): boolean {
	return (
		headers.has('transfer-encoding') ||
		Number(headers.get('content-length') ?? 0) > MAX_ANONYMOUS_BODY
	);
}

export function createHandle(getContext: () => AuthContext): Handle {
	const guard: Handle = async ({ event, resolve }) => {
		const { request, url } = event;
		const { pathname } = url;
		const method = request.method;

		// Typed locals are always present, also on open paths.
		event.locals.level = 'anonymous';
		event.locals.user = null;
		event.locals.session = null;

		const kind = classify(pathname, method);
		if (kind === 'open') return resolve(event);

		const safe = SAFE_METHODS.has(method);
		const origin = request.headers.get('origin');
		if (!safe && origin !== null && origin !== url.origin) {
			return refusal(403, nl.error.responses.forbidden);
		}
		if (!safe && kind === 'session-optional' && tooLarge(request.headers)) {
			return refusal(413, nl.error.responses.tooLarge);
		}

		const token = event.cookies.get(SESSION_COOKIE_NAME);
		const resolved = token ? resolveSession(getContext(), token) : null;
		const level: SessionLevel = resolved?.level ?? 'anonymous';
		if (resolved && resolved.level !== 'anonymous') {
			event.locals.level = resolved.level;
			event.locals.user = resolved.user;
			event.locals.session = resolved.session;
		}

		if (kind === 'session-optional') return noStore(await resolve(event));

		if (level === 'full') {
			if (pathname.startsWith('//')) return refusal(404, nl.error.responses.notFound);
			if (!safe && isApiPath(pathname)) {
				if (origin !== url.origin || request.headers.get('x-requested-with') !== 'fetch') {
					return refusal(403, nl.error.responses.forbidden);
				}
			}
			return noStore(await resolve(event));
		}

		if (level === 'enrol' && ENROL_PATHS.has(pathname)) return noStore(await resolve(event));

		return deny(event.request, url, level);
	};
	return async (input) => setHeader(await guard(input), 'x-robots-tag', 'noindex, nofollow');
}

function deny(request: Request, url: URL, level: SessionLevel): Response {
	const navigation =
		(request.method === 'GET' || request.method === 'HEAD') &&
		wantsHtml(request) &&
		!isApiPath(url.pathname);
	if (!navigation) return refusal(401, nl.error.responses.unauthorized);
	const location = level === 'enrol' ? '/setup/totp' : loginLocation(url);
	return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
}
