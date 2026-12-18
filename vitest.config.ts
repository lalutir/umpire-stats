import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so the PWA plugin stays out of unit test runs.
// Playwright owns tests/e2e.
export default defineConfig({
	plugins: [sveltekit()],
	test: {
		environment: 'node',
		include: [
			'tests/unit/**/*.test.ts',
			'tests/integration/**/*.test.ts',
			'src/**/*.{test,spec}.ts'
		]
	}
});
