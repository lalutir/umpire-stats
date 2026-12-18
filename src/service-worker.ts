// Placeholder service worker: it only takes control of open pages as soon as it installs.
// Deliberately no fetch handler, no caches and no precache: the app shell and the offline
// outbox are a later step (see docs/ARCHITECTURE.md, "Offline model").

interface WorkerEvent {
	waitUntil(promise: Promise<unknown>): void;
}

// A small local type instead of `/// <reference lib="webworker" />`, which conflicts with the
// DOM lib that the shared SvelteKit tsconfig uses.
interface WorkerScope {
	addEventListener(type: 'install' | 'activate', listener: (event: WorkerEvent) => void): void;
	skipWaiting(): Promise<void>;
	clients: { claim(): Promise<void> };
}

const worker = self as unknown as WorkerScope;

worker.addEventListener('install', (event) => {
	event.waitUntil(worker.skipWaiting());
});

worker.addEventListener('activate', (event) => {
	event.waitUntil(worker.clients.claim());
});

export {};
