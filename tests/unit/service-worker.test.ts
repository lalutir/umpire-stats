// The worker's logic (src/lib/pwa/worker.ts) with a fake Cache Storage and network, and the wiring
// in src/service-worker.ts as a source check. The behaviour in a browser: tests/e2e/offline.spec.ts.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorker, NETWORK_TIMEOUT_MS } from '../../src/lib/pwa/worker';
import { uuidv7 } from '../../src/lib/uuid';

const ORIGIN = 'https://knhb.example.test';
const at = (path: string) => ORIGIN + path;
const PRECACHE = ['/_app/immutable/assets/app.css', '/_app/immutable/start.js', '/icons/icon.svg'];

class FakeCache {
	entries = new Map<string, Response>();
	private key = (request: string | { url: string }) =>
		new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
	async match(request: string) {
		return this.entries.get(this.key(request))?.clone();
	}
	async put(request: string, response: Response) {
		this.entries.set(this.key(request), response);
	}
	async delete(request: string) {
		return this.entries.delete(this.key(request));
	}
	async keys() {
		return [...this.entries.keys()].map((url) => ({ url }));
	}
	async addAll(paths: string[]) {
		for (const path of paths) await this.put(path, new Response(path));
	}
}

class FakeCaches {
	stores = new Map<string, FakeCache>();
	async open(name: string) {
		if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
		return this.stores.get(name)!;
	}
	async keys() {
		return [...this.stores.keys()];
	}
	async delete(name: string) {
		return this.stores.delete(name);
	}
	async match(request: string) {
		for (const cache of this.stores.values()) {
			const found = await cache.match(request);
			if (found) return found;
		}
		return undefined;
	}
	pages(version = 'v1') {
		return [...(this.stores.get(`pages-${version}`)?.entries.keys() ?? [])];
	}
}

/** An HTML response as the network gives it: type "basic", which a made Response is not. */
function html(body = 'page', status = 200): Response {
	const response = new Response(body, { status, headers: { 'content-type': 'text/html' } });
	const basic = (made: Response): Response => {
		Object.defineProperty(made, 'type', { value: 'basic' });
		const clone = Response.prototype.clone.bind(made);
		made.clone = () => basic(clone());
		return made;
	};
	return basic(response);
}

let caches: FakeCaches;
let network: ReturnType<typeof vi.fn>;
let skipWaiting: ReturnType<typeof vi.fn>;
let waits: Promise<unknown>[];

beforeEach(() => {
	caches = new FakeCaches();
	network = vi.fn(async () => html());
	skipWaiting = vi.fn(async () => {});
	waits = [];
});
afterEach(() => vi.useRealTimers());

function worker(version = 'v1') {
	return createWorker({
		origin: ORIGIN,
		caches: caches as unknown as CacheStorage,
		fetch: network as never,
		skipWaiting: skipWaiting as never,
		claim: async () => {},
		precache: PRECACHE,
		version
	});
}

async function navigate(app: ReturnType<typeof worker>, path: string): Promise<Response> {
	const response = await app.respond(
		{ method: 'GET', url: at(path), mode: 'navigate' },
		(promise) => waits.push(promise)
	)!;
	await Promise.all(waits);
	return response;
}

describe('install and activate', () => {
	it('precaches the build and does not take over by itself', async () => {
		await worker().install();
		expect([...caches.stores.get('assets-v1')!.entries.keys()]).toEqual(PRECACHE.map(at));
		expect(skipWaiting).not.toHaveBeenCalled();
	});

	it('takes over only when the page asks for it', async () => {
		await worker().message({ type: 'skip-waiting' });
		expect(skipWaiting).toHaveBeenCalledOnce();
	});

	it('carries the stored pages into the new version, fetched again', async () => {
		await navigate(worker('v1'), '/wedstrijden/nieuw');
		network.mockImplementation(async () => html('new build'));
		await worker('v2').install();
		expect(caches.pages('v2')).toEqual([at('/wedstrijden/nieuw')]);
		expect(
			await (await caches.stores.get('pages-v2')!.match(at('/wedstrijden/nieuw')))!.text()
		).toBe('new build');
		await worker('v2').activate();
		expect(await caches.keys()).toEqual(['assets-v2', 'pages-v2']);
	});
});

describe('what is intercepted', () => {
	it.each([
		['POST', '/wedstrijden/nieuw', 'navigate'],
		['GET', '/api/outbox', 'cors'],
		['GET', '/wedstrijden', 'cors']
	])('leaves %s %s (%s) to the browser', (method, path, mode) => {
		const response = worker().respond(
			{ method, url: at(path), mode: mode as RequestMode },
			() => {}
		);
		expect(response).toBeNull();
	});

	it('leaves other origins alone', () => {
		const request = { method: 'GET', url: 'https://elsewhere.test/', mode: 'navigate' as const };
		expect(worker().respond(request, () => {})).toBeNull();
	});

	it('serves built files from any cache, also those of a waiting version', async () => {
		await (await caches.open('assets-v2')).put('/_app/immutable/newer.js', new Response('newer'));
		const response = await worker('v1').respond(
			{ method: 'GET', url: at('/_app/immutable/newer.js'), mode: 'cors' },
			() => {}
		)!;
		expect(await response.text()).toBe('newer');
		expect(network).not.toHaveBeenCalled();
	});
});

describe('pages', () => {
	it('asks the network first and keeps the allowed pages', async () => {
		const app = worker();
		await navigate(app, '/wedstrijden');
		await navigate(app, '/instellingen');
		expect(caches.pages()).toEqual([at('/wedstrijden')]);
	});

	it('shows the stored page without a connection and on a server error', async () => {
		const app = worker();
		network.mockResolvedValueOnce(html('stored'));
		await navigate(app, '/wedstrijden');
		network.mockRejectedValueOnce(new TypeError('offline'));
		expect(await (await navigate(app, '/wedstrijden?opgeslagen=x')).text()).toBe('stored');
		network.mockResolvedValueOnce(html('broken', 502));
		expect(await (await navigate(app, '/wedstrijden')).text()).toBe('stored');
	});

	it('shows the stored page when the network takes too long', async () => {
		const app = worker();
		network.mockResolvedValueOnce(html('stored'));
		await navigate(app, '/');
		vi.useFakeTimers();
		network.mockReturnValueOnce(new Promise(() => {}));
		const response = app.respond({ method: 'GET', url: at('/'), mode: 'navigate' }, () => {})!;
		await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS);
		expect(await (await response).text()).toBe('stored');
	});

	it('does not keep errors or redirects', async () => {
		const app = worker();
		network.mockResolvedValueOnce(html('missing', 404));
		await navigate(app, `/wedstrijden/${uuidv7()}`);
		network.mockResolvedValueOnce(new Response(null, { status: 303 }));
		await navigate(app, '/wedstrijden');
		expect(caches.pages()).toEqual([]);
	});

	it('says in Dutch that a page it does not have needs a connection', async () => {
		network.mockRejectedValue(new TypeError('offline'));
		const response = await navigate(worker(), '/statistieken');
		expect(response.status).toBe(503);
		const body = await response.text();
		expect(body).toContain('<html lang="nl">');
		expect(body).toContain('<meta name="robots" content="noindex, nofollow">');
		expect(body).toContain('Geen verbinding');
		expect(body).toContain('href="/_app/immutable/assets/app.css"');
		expect(body).not.toMatch(/<script|<style|\sstyle=/);
	});
});

describe('the pages are deleted when the login page answers', () => {
	it('clears them on a response, not on a failed fetch', async () => {
		const app = worker();
		await navigate(app, '/wedstrijden');
		network.mockRejectedValueOnce(new TypeError('offline'));
		await navigate(app, '/inloggen');
		expect(caches.pages()).toEqual([at('/wedstrijden')]);
		network.mockResolvedValueOnce(html('bad gateway', 502));
		await navigate(app, '/inloggen');
		expect(caches.pages()).toEqual([at('/wedstrijden')]);
		await navigate(app, '/inloggen?verder=%2Fwedstrijden');
		expect(caches.pages()).toEqual([]);
	});

	it('is not filled again by a fetch that was still under way', async () => {
		const app = worker();
		let answer!: (response: Response) => void;
		network.mockReturnValueOnce(new Promise<Response>((done) => (answer = done)));
		const warming = app.message({ type: 'warm', urls: ['/wedstrijden'] });
		await vi.waitFor(() => expect(network).toHaveBeenCalled());
		await navigate(app, '/inloggen');
		answer(html('old'));
		await warming;
		expect(caches.pages()).toEqual([]);
	});
});

describe('warm', () => {
	it('stores the allowed pages of this site, once unless asked to refresh', async () => {
		const app = worker();
		const urls = [
			'/',
			'/instellingen',
			'https://elsewhere.test/wedstrijden',
			'/wedstrijden?opgeslagen=x'
		];
		await app.message({ type: 'warm', urls });
		await app.message({ type: 'warm', urls });
		expect(caches.pages()).toEqual([at('/')]);
		expect(network).toHaveBeenCalledTimes(1);
		expect(network.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
		await app.message({ type: 'warm', urls, refresh: true });
		expect(network).toHaveBeenCalledTimes(2);
	});
});

describe('src/service-worker.ts', () => {
	const source = readFileSync(resolve(import.meta.dirname, '../../src/service-worker.ts'), 'utf8');

	it('wires install, activate, message and fetch, and skips waiting only on request', () => {
		for (const type of ['install', 'activate', 'message', 'fetch']) {
			expect(source).toContain(`addEventListener('${type}'`);
		}
		expect(source).not.toMatch(/install'[^\n]*skipWaiting/);
		expect(source).not.toMatch(/workbox/i);
	});
});

describe('pages stored under the old English addresses', () => {
	const oldPage = async () => {
		const cache = await caches.open('pages-v1');
		await cache.put(at('/matches?season=2026-2027'), new Response('old'));
	};

	it('are carried into the new version under the Dutch address', async () => {
		await oldPage();
		network.mockImplementation(async () => html('new build'));
		await worker('v2').install();
		expect(caches.pages('v2')).toEqual([at('/wedstrijden?seizoen=2026-2027')]);
	});

	it('an old bookmark opens the stored Dutch page without a connection', async () => {
		const app = worker();
		await navigate(app, '/wedstrijden?seizoen=2026-2027');
		network.mockRejectedValue(new TypeError('offline'));
		const response = await navigate(app, '/matches?season=2026-2027');
		expect(await response.text()).toBe('page');
	});

	it('the offline page links to Dutch addresses only', async () => {
		network.mockRejectedValue(new TypeError('offline'));
		const body = await (await navigate(worker(), '/statistieken')).text();
		const links = [...body.matchAll(/<a[^>]* href="([^"]*)"/g)].map((match) => match[1]);
		expect(links.length).toBeGreaterThan(0);
		for (const link of links) expect(link).toMatch(/^\/($|wedstrijden)/);
	});
});
