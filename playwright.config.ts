import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { E2E_APP_SECRET } from './tests/e2e/constants';

// A dedicated port so a running `vite preview` (4173) is never mistaken for the app under test.
const port = 4178;
const origin = `http://127.0.0.1:${port}`;
// Never ./data. Removed before every run by tests/e2e/reset-db.mjs. In its own folder, because the
// app writes its snapshots next to the database.
const databasePath = join(tmpdir(), 'knhb-statistieken-e2e', 'app.db');
// Originals of imported PDFs. Hash-addressed, so leftovers of an earlier run are harmless.
const attachmentsDir = join(tmpdir(), 'knhb-statistieken-e2e-attachments');

// Set before the config is exported: the test workers read the same values to seed users into the
// same database and to encrypt their TOTP secrets with the server's key.
process.env.APP_SECRET = E2E_APP_SECRET;
process.env.DATABASE_PATH = databasePath;

export default defineConfig({
	testDir: 'tests/e2e',
	fullyParallel: true,
	// Every test logs in on its own browser context, some on two or three. With more workers than
	// this, Chromium on a Windows laptop sometimes fails with ERR_INSUFFICIENT_RESOURCES.
	workers: process.env.CI ? 2 : 3,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? 'github' : 'list',
	use: {
		baseURL: origin,
		trace: 'on-first-retry',
		// A service worker would take requests away from the per-test headers and route handlers.
		// The specs about the worker allow it (offline.spec.ts).
		serviceWorkers: 'block'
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
	// End-to-end tests run against the production build, like the Docker image does, on a fresh
	// database: the server applies the migrations at start, users are seeded by the tests.
	webServer: {
		command: 'node tests/e2e/reset-db.mjs && npm run build && node build',
		url: `${origin}/healthz`,
		timeout: 240_000,
		env: {
			PORT: String(port),
			HOST: '127.0.0.1',
			ORIGIN: origin,
			DATABASE_PATH: databasePath,
			ATTACHMENTS_DIR: attachmentsDir,
			// Like the Docker image: the default of 512 kB is too small for a batch of PDFs.
			BODY_SIZE_LIMIT: '80M',
			APP_SECRET: E2E_APP_SECRET,
			// Like the Docker deployment behind Caddy: the client address is the last value of
			// X-Forwarded-For. Tests send a different one per test, so the per-IP login limits of
			// one test never affect another.
			ADDRESS_HEADER: 'X-Forwarded-For',
			XFF_DEPTH: '1'
		}
	}
});
