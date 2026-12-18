import type { RequestHandler } from './$types';

// Public on purpose (docker-compose healthcheck, uptime checks). Returns nothing but "ok":
// no version, no database state, no cookies.
export const GET: RequestHandler = () =>
	new Response('ok', {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'no-store'
		}
	});
