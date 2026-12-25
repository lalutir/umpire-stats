// The single default-deny request guard (SvelteKit `handle`). Order of decisions:
//
//   0. CSRF for forms: a POST, PUT, PATCH or DELETE with a form content type needs an Origin that
//      is exactly this site's, on every path (403). This is SvelteKit's own rule, moved here so the
//      refusal is Dutch (kit.csrf is off in svelte.config.js); like SvelteKit, not in `vite dev`.
//      A declared body above BODY_SIZE_LIMIT is refused (413).
//   1. open paths (healthz, manifest, icons, service worker, /_app) are resolved untouched: no
//      cookie, database or client-address access.
//   2. CSRF: a state-changing request whose Origin header is present and is not exactly this
//      site's origin is refused (403). A request without Origin falls through to the session
//      check, where it needs a session anyway.
//   2b. an old English address is answered with a 308 to the Dutch one (path and query only, no
//      cookie or database access, the body is not read).
//   3. the session cookie is resolved into event.locals (level anonymous | pending | enrol | full).
//   4. the login and logout routes are served to anyone, with no-store.
//   5. everything else needs a full session. Not logged in: a 303 to the login page for HTML navigations,
//      401 otherwise (also for /api). A session that still needs its second factor can reach
//      /inloggen and /uitloggen only; one that still needs TOTP setup can reach /instellen/totp, /inloggen and
//      /uitloggen only.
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
import { legacyRedirect, toPublic } from '$lib/urls';
import type { AuthContext } from './context';
import { classify, isApiPath, loginLocation, wantsHtml } from './guard';
import { resolveSession, SESSION_COOKIE_NAME, type SessionLevel } from './session';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Paths a person who still has to set up TOTP may use (besides logging in and out). */
const ENROL_PATHS = new Set([toPublic('/setup/totp')]);

/** The content types a form can send, as SvelteKit lists them for its CSRF check. */
const FORM_CONTENT_TYPES = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
	'application/x-sveltekit-formdata'
]);
const FORM_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isForm(request: Request): boolean {
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim() ?? '';
	return FORM_METHODS.has(request.method) && FORM_CONTENT_TYPES.has(type.toLowerCase());
}

/** BODY_SIZE_LIMIT read as adapter-node reads it, with its default. */
export function bodySizeLimit(value: string | undefined): number {
	const text = value ?? '512K';
	const multiplier =
		{ K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[text.slice(-1).toUpperCase() as 'K' | 'M' | 'G'] ?? 1;
	return Number(multiplier === 1 ? text : text.slice(0, -1)) * multiplier;
}

export interface HandleOptions {
	/** `vite dev`: no form origin check, as in SvelteKit. */
	dev?: boolean;
	/** Bytes; a declared body above it is refused. Not checked when absent (`vite dev`). */
	bodyLimit?: number;
}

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

/** For a `+server.ts` that answers one method: the Dutch 405 for every other one. */
export function methodNotAllowed(allow: string): Response {
	const response = refusal(405, nl.error.responses.methodNotAllowed);
	response.headers.set('allow', allow);
	return response;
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

export function createHandle(
	getContext: () => AuthContext,
	{ dev = false, bodyLimit }: HandleOptions = {}
): Handle {
	const guard: Handle = async ({ event, resolve }) => {
		const { request, url } = event;
		const { pathname } = url;
		const method = request.method;

		// Typed locals are always present, also on open paths.
		event.locals.level = 'anonymous';
		event.locals.user = null;
		event.locals.session = null;

		const origin = request.headers.get('origin');
		if (!dev && isForm(request) && origin !== url.origin) {
			return refusal(403, nl.error.responses.forbidden);
		}
		if (bodyLimit !== undefined && Number(request.headers.get('content-length')) > bodyLimit) {
			return refusal(413, nl.error.responses.tooLarge);
		}

		const kind = classify(pathname, method);
		if (kind === 'open') return resolve(event);

		const safe = SAFE_METHODS.has(method);
		if (!safe && origin !== null && origin !== url.origin) {
			return refusal(403, nl.error.responses.forbidden);
		}
		if (!safe && kind === 'session-optional' && tooLarge(request.headers)) {
			return refusal(413, nl.error.responses.tooLarge);
		}

		// after the refusals above, so that a redirect never repeats a post they would stop
		const moved = legacyRedirect(url);
		if (moved !== null) {
			return new Response(null, {
				status: 308,
				headers: { location: moved, 'cache-control': 'no-store' }
			});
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
	const location = level === 'enrol' ? toPublic('/setup/totp') : loginLocation(url);
	return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
}
