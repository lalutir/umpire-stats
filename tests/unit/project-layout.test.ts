import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const exists = (path: string) => existsSync(resolve(root, path));
const isDirectory = (path: string) => exists(path) && statSync(resolve(root, path)).isDirectory();

// Folder layout from docs/ARCHITECTURE.md. Route folders for later steps only hold a .gitkeep:
// no stub match pages. The auth step added the login, logout and setup routes and the settings page.
describe('folder layout', () => {
	it.each([
		'src/lib/server/db',
		'src/lib/server/auth',
		'src/lib/server/import',
		'src/lib/server/stats',
		'src/lib/i18n',
		'src/lib/components',
		'src/routes/(app)/matches',
		'src/routes/(app)/competitions',
		'src/routes/(app)/teams',
		'src/routes/(app)/venues',
		'src/routes/(app)/stats',
		'src/routes/(app)/import',
		'src/routes/(app)/settings',
		'src/routes/(app)/import/excel',
		'src/routes/(app)/import/refassist',
		'src/routes/(app)/competitions/split',
		'src/lib/server/import/refassist',
		'src/routes/(app)/import/report',
		'src/lib/server/import/report',
		'src/routes/(app)/matches/bulk',
		'src/lib/server/import/excel',
		'src/lib/server/import/xlsx',
		'src/routes/api',
		'static',
		'tests/unit',
		'tests/integration',
		'tests/e2e',
		'drizzle'
	])('has the directory %s', (path) => {
		expect(isDirectory(path), path).toBe(true);
	});

	it.each([
		'src/hooks.server.ts',
		'src/lib/i18n/nl.ts',
		'src/lib/server/db/schema.ts',
		'src/app.html',
		'src/service-worker.ts',
		'src/lib/pwa/worker.ts',
		'src/lib/offline/outbox.ts',
		'src/lib/offline/sync.ts',
		'src/routes/api/outbox/+server.ts',
		'src/routes/healthz/+server.ts',
		'src/routes/(app)/+page.svelte',
		'src/routes/(app)/+layout.server.ts',
		'src/routes/(app)/settings/+page.server.ts',
		'src/routes/login/+page.server.ts',
		'src/routes/logout/+server.ts',
		'src/routes/setup/totp/+page.server.ts',
		'src/lib/server/auth/guard.ts',
		'src/lib/server/auth/handle.ts',
		'src/lib/server/auth/cli.ts',
		'src/routes/(app)/import/excel/+page.server.ts',
		'src/routes/(app)/import/excel/[runId]/+page.server.ts',
		'src/routes/(app)/import/excel/[runId]/report/+page.server.ts',
		'src/routes/(app)/matches/bulk/+page.server.ts',
		'src/routes/(app)/import/refassist/+page.server.ts',
		'src/routes/(app)/import/refassist/[runId]/+page.server.ts',
		'src/routes/(app)/import/report/+page.server.ts',
		'src/routes/(app)/import/report/[runId]/+page.server.ts',
		'src/routes/(app)/competitions/split/+page.server.ts',
		'src/routes/(app)/matches/+page.server.ts',
		'src/routes/(app)/matches/new/+page.server.ts',
		'src/routes/(app)/matches/[id]/edit/+page.server.ts',
		'src/routes/(app)/matches/[id]/+page.server.ts',
		'src/routes/(app)/stats/+page.server.ts',
		'src/routes/(app)/stats/+page.svelte',
		'src/routes/(app)/stats/[view]/+page.server.ts',
		'src/routes/(app)/stats/[view]/+page.svelte',
		'src/routes/(app)/stats/colleagues/[id]/+page.server.ts',
		'src/routes/(app)/stats/colleagues/[id]/+page.svelte',
		'src/lib/server/db/stats-selection.ts',
		'src/lib/server/stats/items.ts',
		'src/lib/server/stats/trend.ts',
		'src/lib/server/stats/calibration.ts',
		'src/lib/server/stats/progression.ts',
		'src/lib/server/stats/bests.ts',
		'src/lib/server/stats/feedback.ts',
		'src/lib/server/stats/report.ts',
		'src/routes/(app)/report/+page.server.ts',
		'src/routes/(app)/report/+page.svelte',
		'src/lib/components/ReportTable.svelte',
		'src/lib/server/stats/team-feedback.ts',
		'src/lib/server/stats/match-character.ts',
		'src/lib/server/stats/venues.ts',
		'src/lib/server/stats/rhythm.ts',
		'src/lib/server/stats/rematches.ts',
		'src/lib/server/stats/coaches.ts',
		'src/lib/server/stats/colleague-detail.ts',
		'src/lib/server/stats/completeness.ts',
		'src/lib/server/stats/international.ts',
		'src/lib/server/stats/filters.ts',
		'src/lib/server/db/stats-facts.ts',
		'src/lib/stats-query.ts',
		'src/lib/stats-links.ts',
		'src/lib/server/import/excel/execute.ts',
		'src/lib/server/import/excel/lifecycle.ts',
		'src/lib/server/import/refassist/parse.ts',
		'src/lib/server/import/refassist/execute.ts',
		'src/lib/server/import/refassist/lifecycle.ts',
		'src/lib/server/import/report/parse.ts',
		'src/lib/server/import/report/execute.ts',
		'src/lib/server/import/report/lifecycle.ts',
		'src/lib/server/import/xlsx/zip.ts',
		'src/lib/server/import/xlsx/read.ts',
		'src/lib/server/db/bulk-edit.ts',
		'src/routes/(app)/+page.server.ts',
		'src/routes/(app)/feedback/+page.server.ts',
		'src/routes/(app)/feedback/new/+page.server.ts',
		'src/routes/(app)/feedback/[id]/+page.server.ts',
		'src/lib/server/db/feedback-entries.ts',
		'src/lib/server/stats/summary.ts',
		'src/lib/feedback-form.ts',
		'src/lib/components/NameReview.svelte',
		'src/routes/(app)/seasons/+page.server.ts',
		'src/routes/(app)/competitions/+page.server.ts',
		'src/routes/(app)/competitions/[id]/+page.server.ts',
		'src/routes/(app)/teams/+page.server.ts',
		'src/routes/(app)/venues/+page.server.ts',
		'src/lib/competition-form.ts',
		'src/lib/server/db/seasons.ts',
		'src/lib/server/db/competitions.ts',
		'src/lib/server/db/merge.ts',
		'scripts/create-user.ts',
		'scripts/build-cli.mjs',
		'scripts/smoke.mjs',
		'scripts/backup.ts',
		'scripts/compose.smoke.yml',
		'docker-compose.yml',
		'Caddyfile',
		'.github/dependabot.yml',
		'src/lib/server/backup.ts',
		'src/lib/server/restore.ts',
		'src/lib/server/export/export.ts',
		'src/routes/(app)/export/+page.server.ts',
		'src/routes/(app)/export/download/+server.ts',
		'src/lib/server/restore-verify-cli.ts',
		'scripts/restore-verify.ts',
		'.github/workflows/image.yml',
		'static/robots.txt',
		'static/icons/icon.svg'
	])('has the file %s', (path) => {
		expect(exists(path), path).toBe(true);
	});

	// DATABASE_PATH defaults to ./data/app.db: a fresh checkout needs the data/ folder to exist.
	it('keeps data/ in the checkout (via .gitkeep) for the default database path', () => {
		expect(exists('data/.gitkeep')).toBe(true);
	});

	it('serves /healthz from outside the (app) group, the home page from inside it', () => {
		// The (app) group re-checks the session level (defence in depth behind the hook); health
		// checks stay public.
		expect(exists('src/routes/healthz/+server.ts')).toBe(true);
		expect(exists('src/routes/(app)/healthz')).toBe(false);
		expect(exists('src/routes/+page.svelte')).toBe(false);
	});
});

describe('configuration files', () => {
	it.each([
		'svelte.config.js',
		'vite.config.ts',
		'vitest.config.ts',
		'playwright.config.ts',
		'drizzle.config.ts',
		'pwa-assets.config.ts',
		'eslint.config.js',
		'tsconfig.json',
		'.prettierrc',
		'.prettierignore',
		'.npmrc',
		'.nvmrc',
		'.dockerignore',
		'Dockerfile',
		'.env.example'
	])('has %s', (path) => {
		expect(exists(path), path).toBe(true);
	});
});
