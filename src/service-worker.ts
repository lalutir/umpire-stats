// The service worker: app files and a few recently viewed pages, for bad reception. The logic and
// its rules are in src/lib/pwa/worker.ts (docs/decisions/0010-offline.md); this file only connects
// it to the browser. A new version waits until the owner accepts the update prompt.

/// <reference types="@sveltejs/kit" />
import { build, files, version } from '$service-worker';
import { createWorker, type WorkerMessage } from './lib/pwa/worker';

interface WorkerEvent {
	waitUntil(promise: Promise<unknown>): void;
}

interface FetchEventLike extends WorkerEvent {
	request: Request;
	respondWith(response: Promise<Response>): void;
}

// A small local type instead of `/// <reference lib="webworker" />`, which conflicts with the
// DOM lib that the shared SvelteKit tsconfig uses.
interface WorkerScope {
	location: { origin: string };
	addEventListener(type: 'install' | 'activate', listener: (event: WorkerEvent) => void): void;
	addEventListener(type: 'fetch', listener: (event: FetchEventLike) => void): void;
	addEventListener(
		type: 'message',
		listener: (event: WorkerEvent & { data: WorkerMessage }) => void
	): void;
	skipWaiting(): Promise<void>;
	clients: { claim(): Promise<void> };
}

const scope = self as unknown as WorkerScope;

const worker = createWorker({
	origin: scope.location.origin,
	caches,
	fetch: (input, init) => fetch(input, init),
	skipWaiting: () => scope.skipWaiting(),
	claim: () => scope.clients.claim(),
	precache: [...build, ...files],
	version
});

scope.addEventListener('install', (event) => event.waitUntil(worker.install()));
scope.addEventListener('activate', (event) => event.waitUntil(worker.activate()));
scope.addEventListener('message', (event) => event.waitUntil(worker.message(event.data)));
scope.addEventListener('fetch', (event) => {
	const response = worker.respond(event.request, (promise) => event.waitUntil(promise));
	if (response) event.respondWith(response);
});

export {};
