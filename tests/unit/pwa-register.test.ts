import { afterEach, describe, expect, it, vi } from 'vitest';
import { activateUpdate, registerServiceWorker } from '../../src/lib/pwa/register';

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

	it('reports a waiting version only when another one is in control', async () => {
		const waiting = {};
		const registration = { waiting, addEventListener: vi.fn(), update: vi.fn() };
		const register = vi.fn().mockResolvedValue(registration);
		vi.stubEnv('PROD', true);
		vi.stubGlobal('document', { addEventListener: vi.fn() });
		const onWaiting = vi.fn();

		vi.stubGlobal('navigator', { serviceWorker: { register, controller: null } });
		await registerServiceWorker(onWaiting);
		expect(onWaiting).not.toHaveBeenCalled();

		vi.stubGlobal('navigator', { serviceWorker: { register, controller: {} } });
		await registerServiceWorker(onWaiting);
		expect(onWaiting).toHaveBeenCalledExactlyOnceWith(waiting);
	});
});

describe('activateUpdate', () => {
	it('tells the waiting worker to take over and reloads once it has', () => {
		const addEventListener = vi.fn();
		const reload = vi.fn();
		vi.stubGlobal('navigator', { serviceWorker: { addEventListener } });
		vi.stubGlobal('location', { reload });
		const worker = { postMessage: vi.fn() };

		activateUpdate(worker as never);

		expect(worker.postMessage).toHaveBeenCalledWith({ type: 'skip-waiting' });
		expect(reload).not.toHaveBeenCalled();
		const [type, listener, options] = addEventListener.mock.calls[0];
		expect([type, options]).toEqual(['controllerchange', { once: true }]);
		listener();
		expect(reload).toHaveBeenCalledOnce();
	});
});
