import { createHash } from 'node:crypto';
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// SvelteKit renders its route announcer (an invisible live region for screen readers) with this
// inline style attribute (node_modules/@sveltejs/kit/src/core/sync/write_root.js). A strict
// style-src blocks it, which logs a violation and makes the announcer's text visible. It is
// allowed by hash, for style attributes only (style-src-attr): the exact string, nothing else, and
// never 'unsafe-inline'. tests/unit/csp-static.test.ts checks the string against SvelteKit's
// source, so a SvelteKit upgrade that changes it fails the tests instead of the page.
const ANNOUNCER_STYLE =
	'position: absolute; left: 0; top: 0; clip: rect(0 0 0 0); clip-path: inset(50%); overflow: hidden; white-space: nowrap; width: 1px; height: 1px';
/** @type {`sha256-${string}`} */
const announcerStyleHash = `sha256-${createHash('sha256').update(ANNOUNCER_STYLE).digest('base64')}`;

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: adapter(),
		// Registration is done by hand in src/lib/pwa/register.ts (production only).
		serviceWorker: { register: false },
		// SvelteKit's check of the Origin of a form post is off because its refusal is English and
		// cannot be changed: src/lib/server/auth/handle.ts applies the same rule, in Dutch, to
		// every request before anything else (and the stricter rule for other requests).
		csrf: { trustedOrigins: ['*'] },
		// The one place the Content-Security-Policy is set (Caddy sets none, see docs/SECURITY.md).
		// Nonce mode: SvelteKit adds a fresh nonce to its own inline script on every response, so
		// 'unsafe-inline' is never needed. Built CSS is external (no inline styles). In `vite dev`
		// SvelteKit relaxes style-src itself because Vite injects <style> tags; that never applies
		// to the production build.
		csp: {
			mode: 'nonce',
			directives: {
				'default-src': ['self'],
				'script-src': ['self'],
				'style-src': ['self'],
				'style-src-attr': ['unsafe-hashes', announcerStyleHash],
				'img-src': ['self', 'data:'],
				'font-src': ['self'],
				'connect-src': ['self'],
				'manifest-src': ['self'],
				'worker-src': ['self'],
				'object-src': ['none'],
				'base-uri': ['self'],
				'form-action': ['self'],
				'frame-ancestors': ['none']
			}
		}
	}
};

export default config;
