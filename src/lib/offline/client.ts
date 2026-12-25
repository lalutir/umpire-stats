// The browser side of the outbox, shared by the match form, the status list and the logout button:
// one store, one run at a time across tabs, and a window event after every change.

import { deletePageCaches } from '../pwa/cache-rules';
import { toPublic } from '../urls';
import { indexedDbStore, type Store } from './outbox';
import { syncOutbox, type SyncResult } from './sync';

export const OUTBOX_EVENT = 'knhb-outbox';

let store: Store | undefined;
let persisted = false;

export function outboxStore(): Store {
	store ??= indexedDbStore();
	return store;
}

/** Asks the browser once not to evict the outbox when space runs low. */
export function keepStorage(): void {
	if (persisted) return;
	persisted = true;
	void navigator.storage?.persist?.().catch(() => false);
}

export function announceOutbox(detail: Partial<SyncResult> = {}): void {
	window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail }));
}

/** Has the service worker store these pages (again, with `refresh`), when there is one. */
export async function warmPages(urls: string[], refresh = false): Promise<void> {
	if (!('serviceWorker' in navigator)) return;
	const registration = await navigator.serviceWorker.getRegistration();
	registration?.active?.postMessage({ type: 'warm', urls, refresh });
}

/** True when the service worker can answer a navigation without a connection. */
export function hasOfflinePages(): boolean {
	return !!navigator.serviceWorker?.controller;
}

export async function syncNow(userId: string, force = false): Promise<SyncResult> {
	const run = () =>
		syncOutbox(
			{
				store: outboxStore(),
				fetch: (input, init) => fetch(input, init),
				now: Date.now,
				userId
			},
			{ force }
		);
	const result = navigator.locks ? await navigator.locks.request(OUTBOX_EVENT, run) : await run();
	if (result.synced.length > 0) {
		const pages = result.synced.flatMap((id) => [`/matches/${id}`, `/matches/${id}/edit`]);
		await warmPages(['/matches', ...pages].map(toPublic), true);
	}
	announceOutbox(result);
	return result;
}

/** Deletes the stored pages (they hold the owner's data). The built files stay. */
export async function clearPageCaches(): Promise<void> {
	if ('caches' in window) await deletePageCaches(caches);
}
