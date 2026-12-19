// What the login routes need to know about the caller, read once per request. The address comes
// from event.getClientAddress(), which adapter-node resolves from X-Forwarded-For when
// ADDRESS_HEADER is configured (docs/DEPLOYMENT.md). It throws when that header is configured but
// absent (for example a request that bypassed the proxy): then the caller counts as 'unknown'
// instead of failing the request.

import type { RequestEvent } from '@sveltejs/kit';

export interface ClientInfo {
	ip: string | null;
	userAgent: string | null;
}

export function clientInfo(
	event: Pick<RequestEvent, 'getClientAddress'> & { request: Pick<Request, 'headers'> }
): ClientInfo {
	let ip: string | null = null;
	try {
		ip = event.getClientAddress() || null;
	} catch {
		ip = null;
	}
	const userAgent = event.request.headers.get('user-agent');
	return { ip, userAgent: userAgent ? userAgent.slice(0, 512) : null };
}
