/**
 * Registers the service worker that SvelteKit builds from src/service-worker.ts.
 * Production only: in dev the worker would shadow Vite's module graph.
 * The worker is a placeholder with no caching; offline support is a later step.
 */
export async function registerServiceWorker(): Promise<void> {
	if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

	try {
		await navigator.serviceWorker.register('/service-worker.js');
	} catch (error) {
		console.error('Service worker registration failed', error);
	}
}
