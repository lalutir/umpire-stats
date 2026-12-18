import { sveltekit } from '@sveltejs/kit/vite';
import { SvelteKitPWA } from '@vite-pwa/sveltekit';
import { defineConfig } from 'vite';
import { manifest } from './src/lib/pwa/manifest';

export default defineConfig({
	plugins: [
		sveltekit(),
		// SvelteKit builds src/service-worker.ts itself (output: /service-worker.js). The plugin
		// only contributes the web app manifest; the worker has no precache manifest on purpose.
		SvelteKitPWA({
			strategies: 'injectManifest',
			srcDir: 'src',
			filename: 'service-worker.ts',
			injectRegister: false,
			manifest,
			injectManifest: { injectionPoint: undefined }
		})
	]
});
