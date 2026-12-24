/**
 * Registers the service worker that SvelteKit builds from src/service-worker.ts and reports a new
 * version that is waiting. Production only: in dev the worker would shadow Vite's module graph.
 */
export async function registerServiceWorker(
	onWaiting: (worker: ServiceWorker) => void = () => {}
): Promise<void> {
	if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

	try {
		const registration = await navigator.serviceWorker.register('/service-worker.js');
		// Without a controller this is the first install, not an update.
		const report = (worker: ServiceWorker | null) => {
			if (worker && navigator.serviceWorker.controller) onWaiting(worker);
		};
		report(registration.waiting);
		registration.addEventListener('updatefound', () => {
			const worker = registration.installing;
			worker?.addEventListener('statechange', () => {
				if (worker.state === 'installed') report(worker);
			});
		});
		// An installed app can stay open for days: look again when it comes back to the front.
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void registration.update().catch(() => {});
		});
	} catch (error) {
		console.error('Service worker registration failed', error);
	}
}

/** The owner accepted the update: let the waiting worker take over, then load the new version. */
export function activateUpdate(worker: ServiceWorker): void {
	navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
		once: true
	});
	worker.postMessage({ type: 'skip-waiting' });
}
