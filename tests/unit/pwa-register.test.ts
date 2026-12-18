import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from '../../src/lib/pwa/register';

function stubBrowser(register: ReturnType<typeof vi.fn>) {
	vi.stubGlobal('navigator', { serviceWorker: { register } });
}

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('registerServiceWorker', () => {
	it('does nothing outside production builds (the worker would shadow Vite in dev)', async () => {
		const register = vi.fn();
		stubBrowser(register);
		vi.stubEnv('PROD', false);

		await registerServiceWorker();

		expect(register).not.toHaveBeenCalled();
	});

	it('registers /service-worker.js in production', async () => {
		const register = vi.fn().mockResolvedValue({});
		stubBrowser(register);
		vi.stubEnv('PROD', true);

		await registerServiceWorker();

		expect(register).toHaveBeenCalledExactlyOnceWith('/service-worker.js');
	});

	it('does not throw in browsers without service worker support', async () => {
		vi.stubGlobal('navigator', {});
		vi.stubEnv('PROD', true);

		await expect(registerServiceWorker()).resolves.toBeUndefined();
	});

	it('logs a failed registration instead of breaking the page', async () => {
		const failure = new Error('blocked');
		stubBrowser(vi.fn().mockRejectedValue(failure));
		vi.stubEnv('PROD', true);
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(registerServiceWorker()).resolves.toBeUndefined();

		expect(log).toHaveBeenCalledWith('Service worker registration failed', failure);
	});
});
