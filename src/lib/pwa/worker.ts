// The logic of the service worker (src/service-worker.ts wires it to the browser). It takes its
// globals as arguments so it can be tested without a browser. Rules: docs/decisions/0010-offline.md.
//
// Two caches per build: assets-<version> (built files and icons, all public) and pages-<version>
// (HTML of a few pages, which holds the owner's data). The pages are deleted at logout and as soon
// as the server answers for /login. Responses are stored although the server says no-store: that
// header is deliberately overridden here, for these pages only, so they can be read offline.

import { nl } from '../i18n/nl';
import { toPublic } from '../urls';
import {
	deletePageCaches,
	mayStore,
	overLimit,
	PAGES_PREFIX,
	pageKey,
	storable
} from './cache-rules';

/** How long a navigation waits for the network before a stored page is shown. */
export const NETWORK_TIMEOUT_MS = 3000;

export interface WorkerEnvironment {
	origin: string;
	caches: CacheStorage;
	fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
	skipWaiting: () => Promise<void>;
	claim: () => Promise<void>;
	/** Built files and static files, as SvelteKit lists them. */
	precache: readonly string[];
	version: string;
}

export interface FetchRequest {
	method: string;
	url: string;
	mode: RequestMode;
}

export interface WorkerMessage {
	type?: string;
	urls?: unknown;
	refresh?: boolean;
}

export function createWorker(env: WorkerEnvironment) {
	const assetsName = `assets-${env.version}`;
	const pagesName = `${PAGES_PREFIX}${env.version}`;
	const precached = new Set(env.precache);
	// Counts the times the pages were cleared: a fetch that started before must not fill them again.
	let generation = 0;

	async function store(key: string, response: Response, started: number): Promise<void> {
		if (started !== generation) return;
		const pages = await env.caches.open(pagesName);
		// Delete first: the order of keys() is the order of storing, so this one becomes the newest.
		await pages.delete(key, { ignoreVary: true });
		await pages.put(key, response);
		const keys = (await pages.keys()).map((request) => request.url);
		for (const old of overLimit(keys)) await pages.delete(old, { ignoreVary: true });
		if (started !== generation) await env.caches.delete(pagesName);
	}

	function clearPages(): Promise<void> {
		generation += 1;
		return deletePageCaches(env.caches);
	}

	/** Fetches a page the way a navigation would and keeps it, if it may be kept. */
	async function fetchAndStore(key: string): Promise<void> {
		const started = generation;
		try {
			const response = await env.fetch(key, {
				credentials: 'same-origin',
				redirect: 'manual',
				headers: { accept: 'text/html' }
			});
			if (storable(response)) await store(key, response, started);
		} catch {
			// No connection: what is stored stays as it was.
		}
	}

	async function install(): Promise<void> {
		const assets = await env.caches.open(assetsName);
		await assets.addAll([...env.precache]);
		// Carry the pages over, fresh from the server, so they stay readable after the update even
		// when the new version first starts without a connection. Pages stored under an old address
		// are fetched and kept under the new one.
		const carried = new Set<string>();
		for (const name of await env.caches.keys()) {
			if (!name.startsWith(PAGES_PREFIX) || name === pagesName) continue;
			for (const request of await (await env.caches.open(name)).keys()) {
				const key = pageKey(new URL(request.url));
				if (key) carried.add(key);
			}
		}
		for (const key of carried) await fetchAndStore(key);
	}

	async function activate(): Promise<void> {
		for (const name of await env.caches.keys()) {
			const ours = name.startsWith('assets-') || name.startsWith(PAGES_PREFIX);
			if (ours && name !== assetsName && name !== pagesName) await env.caches.delete(name);
		}
		await env.claim();
	}

	async function warm(urls: unknown, refresh: boolean): Promise<void> {
		if (!Array.isArray(urls)) return;
		for (const value of urls) {
			if (typeof value !== 'string') continue;
			const url = new URL(value, env.origin);
			const key = url.origin === env.origin && mayStore(url) ? pageKey(url) : null;
			if (!key) continue;
			const pages = await env.caches.open(pagesName);
			if (!refresh && (await pages.match(key, { ignoreVary: true }))) continue;
			await fetchAndStore(key);
		}
	}

	function message(data: WorkerMessage | null | undefined): Promise<void> {
		if (data?.type === 'skip-waiting') return env.skipWaiting();
		if (data?.type === 'warm') return warm(data.urls, data.refresh === true);
		return Promise.resolve();
	}

	function offlinePage(): Response {
		const styles = env.precache
			.filter((path) => path.endsWith('.css'))
			.map((path) => `<link rel="stylesheet" href="${path}">`)
			.join('');
		const text = nl.offline.page;
		const html =
			'<!doctype html><html lang="nl"><head><meta charset="utf-8">' +
			'<meta name="viewport" content="width=device-width, initial-scale=1">' +
			'<meta name="robots" content="noindex, nofollow">' +
			`<title>${text.title} - ${nl.app.name}</title>${styles}</head><body><main>` +
			`<h1>${text.title}</h1><p>${text.body}</p>` +
			`<p><a class="button" href="${toPublic('/matches/new')}">${nl.nav.newMatch}</a></p>` +
			`<p><a class="button secondary" href="${toPublic('/matches')}">${nl.nav.matches}</a></p>` +
			'</main></body></html>';
		return new Response(html, {
			status: 503,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
	}

	async function fromCaches(request: FetchRequest): Promise<Response> {
		// Any cache: a page stored from a newer build finds the files the waiting worker fetched.
		const found = await env.caches.match(request.url, { ignoreVary: true });
		return found ?? env.fetch(request as Request);
	}

	async function loginPage(request: FetchRequest): Promise<Response> {
		let response: Response;
		try {
			response = await env.fetch(request as Request);
		} catch {
			return offlinePage();
		}
		// The server answered for the login page: nobody may still read the pages from before.
		if (response.status < 500) await clearPages();
		return response;
	}

	/** Network first; the stored page when there is no connection, a server error or no answer. */
	async function page(
		request: FetchRequest,
		url: URL,
		waitUntil: (promise: Promise<unknown>) => void
	): Promise<Response> {
		const key = pageKey(url);
		const pages = await env.caches.open(pagesName);
		const cached = key ? await pages.match(key, { ignoreVary: true }) : undefined;
		const started = generation;
		const network = env.fetch(request as Request).then((response) => {
			if (key && mayStore(url) && storable(response)) {
				waitUntil(store(key, response.clone(), started));
			}
			return response;
		});
		if (!cached) return network.catch(() => offlinePage());

		let timer: ReturnType<typeof setTimeout> | undefined;
		const slow = new Promise<Response>((resolve) => {
			timer = setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS);
		});
		waitUntil(network.catch(() => {}));
		return Promise.race([
			network.then(
				(response) => (response.status >= 500 ? cached : response),
				() => cached
			),
			slow
		]).finally(() => clearTimeout(timer));
	}

	/** The response for a request, or null to leave it to the browser. */
	function respond(
		request: FetchRequest,
		waitUntil: (promise: Promise<unknown>) => void
	): Promise<Response> | null {
		if (request.method !== 'GET') return null;
		const url = new URL(request.url);
		if (url.origin !== env.origin) return null;
		if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return null;
		if (url.pathname.startsWith('/_app/immutable/') || precached.has(url.pathname)) {
			return fromCaches(request);
		}
		if (request.mode !== 'navigate') return null;
		// '/login' too: an old bookmark, which the server redirects
		if (url.pathname === toPublic('/login') || url.pathname === '/login') {
			return loginPage(request);
		}
		return page(request, url, waitUntil);
	}

	return { install, activate, message, respond };
}
