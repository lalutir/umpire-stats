import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// A dedicated port so a running `vite preview` (4173) is never mistaken for the app under test.
const port = 4178;
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: 'tests/e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? 'github' : 'list',
	use: {
		baseURL: origin,
		trace: 'on-first-retry'
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true
			}
		}
	],
	// End-to-end tests run against the production build, like the Docker image does.
	webServer: {
		command: 'npm run build && node build',
		url: `${origin}/healthz`,
		timeout: 180_000,
		env: {
			PORT: String(port),
			HOST: '127.0.0.1',
			ORIGIN: origin,
			// Never ./data: the scaffold opens no database, but keep the path out of the repo anyway.
			DATABASE_PATH: join(tmpdir(), 'knhb-statistieken-e2e.db')
		}
	}
});
