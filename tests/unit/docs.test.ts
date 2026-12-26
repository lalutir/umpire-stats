import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPETITION_SCOPES, MATCH_SCOPES, REVISION_REASONS } from '../../src/lib/enums';

const root = resolve(import.meta.dirname, '../..');
const readText = (file: string) => readFileSync(resolve(root, file), 'utf8');
const scripts = (JSON.parse(readText('package.json')) as { scripts: Record<string, string> })
	.scripts;

describe('CLAUDE.md commands', () => {
	const claude = readText('CLAUDE.md');
	const section = claude.match(/## Commands\n([\s\S]*?)\n## /)?.[1] ?? '';

	it('has a Commands section', () => {
		expect(section.length).toBeGreaterThan(0);
	});

	it('only mentions npm scripts that exist, except those marked as coming later', () => {
		const missing: string[] = [];
		for (const line of section.split('\n')) {
			for (const match of line.matchAll(/`npm run ([\w:-]+)/g)) {
				const name = match[1];
				if (scripts[name]) continue;
				// A script that does not exist yet must say which step brings it.
				if (!/coming with/i.test(line)) missing.push(name);
			}
		}
		expect(missing).toEqual([]);
	});

	it('lists every script the scaffold added to the workflow', () => {
		for (const name of ['dev', 'build', 'check', 'lint', 'format', 'test:e2e']) {
			expect(section, name).toContain(`npm run ${name}`);
		}
		expect(section).toContain('npm test');
		expect(section).toContain('npm ci');
		for (const name of ['db:generate', 'db:migrate', 'icons:generate']) {
			expect(section, name).toContain(name);
		}
	});

	it('documents user:create now that the auth step has built it, with the container command', () => {
		const line = section.split('\n').find((l) => l.includes('user:create')) ?? '';
		expect(line).not.toMatch(/coming with/i);
		expect(scripts['user:create']).toMatch(/scripts\/create-user\.ts/);
		expect(line).toContain('node build/scripts/create-user.js');
	});
});

describe('ADR 0001 (stack)', () => {
	const adr = readText('docs/decisions/0001-stack.md');

	it('is accepted', () => {
		expect(adr).toMatch(/^Status: accepted/m);
	});

	it('records SvelteKit 2 with adapter-node and the reason for not using SvelteKit 3', () => {
		expect(adr).toContain('SvelteKit 2');
		expect(adr).toContain('adapter-node');
		expect(adr).toMatch(/### SvelteKit 2, not 3/);
	});

	it('records pinned versions for the framework packages', () => {
		for (const name of ['@sveltejs/kit', '@sveltejs/adapter-node', 'typescript', 'vite']) {
			expect(adr, name).toContain(`\`${name}\``);
		}
	});
});

describe('ADR 0004 (public routes)', () => {
	// CLAUDE.md rule 2: opting a route out of the login needs an ADR.
	it('is accepted and names every public path, including login and logout', () => {
		const adr = readText('docs/decisions/0004-public-routes.md');
		expect(adr).toMatch(/^Status: accepted/m);
		for (const path of [
			'/healthz',
			'/robots.txt',
			'/manifest.webmanifest',
			'/icons/',
			'/service-worker.js',
			'/_app/',
			'/inloggen',
			'/uitloggen',
			'/login',
			'/logout'
		]) {
			expect(adr, path).toContain(`\`${path}\``);
		}
	});

	it('no longer carries the interim exception for the placeholder home page', () => {
		const adr = readText('docs/decisions/0004-public-routes.md');
		expect(adr).not.toMatch(/interim exception for the placeholder home page, which (is|stays)/i);
		expect(adr).toMatch(/`\/uitloggen`[^\n]*`POST` only/);
	});
});

describe('ADR 0003 (authentication)', () => {
	const adr = readText('docs/decisions/0003-auth.md');

	it('records the limits that the owner has to know about', () => {
		for (const topic of [
			'First-use window',
			'No reset flow',
			'APP_SECRET',
			'Lockout lives in `audit_log`',
			'Refusals are coalesced',
			'Serial login gate'
		]) {
			expect(adr, topic).toContain(topic);
		}
		// Losing APP_SECRET voids the TOTP secrets and the recovery codes: say it where it is acted on.
		for (const file of ['docs/DEPLOYMENT.md', 'docs/SECURITY.md', '.env.example']) {
			expect(readText(file), file).toMatch(/APP_SECRET/);
		}
		expect(readText('docs/DEPLOYMENT.md')).toMatch(/Back it up/i);
	});

	it('says that a sustained probe keeps the owner locked out, and where to read the ways out', () => {
		// The behaviour itself is pinned in tests/integration/rate-limit.test.ts; here only that the
		// documents do not go back to promising the owner can never be kept out.
		expect(adr).toContain('A sustained probe keeps the owner locked out');
		expect(adr).not.toMatch(/never lock the owner out for good/i);
		expect(adr).toMatch(/does \*\*not\*\* clear it/);

		const deployment = readText('docs/DEPLOYMENT.md');
		expect(deployment).toMatch(/renews it/);
		expect(deployment).toMatch(/different email/i);
		expect(deployment).toMatch(/block the source on the droplet/);

		expect(readText('docs/SECURITY.md')).toMatch(
			/Known limit: the first attempt after a lock ends/
		);
	});
});

describe('ADR 0005 (database conventions)', () => {
	const adr = readText('docs/decisions/0005-database-conventions.md');

	it('is accepted', () => {
		expect(adr).toMatch(/^Status: accepted/m);
	});

	it('names the rules the database layer follows', () => {
		for (const rule of [
			'UUID v7',
			'Soft delete only',
			'Partial unique indexes',
			'append-only by triggers',
			'allow-destructive',
			'migrateDatabase()',
			'typeof guard'
		]) {
			expect(adr, rule).toContain(rule);
		}
	});

	it('is backed by the files it names', () => {
		for (const file of [
			'src/lib/server/db/schema.ts',
			'src/lib/server/db/client.ts',
			'src/lib/server/db/matches.ts',
			'src/lib/server/db/checks.ts',
			'src/lib/uuid.ts',
			'tests/unit/migration-safety.test.ts',
			'tests/integration/db-generate-sync.test.ts'
		]) {
			expect(adr, file).toContain(file);
			expect(existsSync(resolve(root, file)), file).toBe(true);
		}
	});
});

// docs/DATA-MODEL.md must say what the database layer really does. These checks tie the document
// to the code and the committed migration, so the two cannot drift apart unnoticed.
describe('DATA-MODEL.md (database layer)', () => {
	const model = readText('docs/DATA-MODEL.md');
	const sectionOf = (heading: string) => {
		const start = model.indexOf(`### ${heading}\n`);
		expect(start, `section ${heading}`).toBeGreaterThanOrEqual(0);
		const next = model.indexOf('\n#', start + 1);
		return model.slice(start, next === -1 ? undefined : next);
	};

	it('lists every table the migrations create under "What exists in the schema"', () => {
		const tables = [
			'drizzle/0000_initial_schema.sql',
			'drizzle/0002_auth_tables.sql',
			'drizzle/0003_import_pipeline.sql',
			'drizzle/0005_season_competition_management.sql',
			'drizzle/0007_feedback_notes.sql',
			'drizzle/0009_feedback_entries.sql'
		].flatMap((file) => [...readText(file).matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1]));
		expect(tables).toHaveLength(23);
		expect(tables).toEqual(expect.arrayContaining(['user', 'session', 'recovery_code']));
		const section = model.match(/## What exists in the schema\n([\s\S]*?)\n## /)?.[1] ?? '';
		for (const table of tables) expect(section, table).toContain(`\`${table}\``);
	});

	it('describes the auth tables without storing tokens or plaintext secrets', () => {
		const auth = sectionOf('user, session, recovery_code');
		for (const column of ['token_hash', 'totp_secret_encrypted', 'totp_last_step', 'code_hash']) {
			expect(auth, column).toContain(column);
		}
		expect(auth).toMatch(/token itself is never stored/);
	});

	it('documents the revision reasons of the code (including delete) and the snapshot shape', () => {
		const revision = sectionOf('match_revision');
		for (const reason of REVISION_REASONS) expect(revision, reason).toContain(`'${reason}'`);
		expect(revision).toContain('"version":1');
		expect(revision).toMatch(/soft-deleted grades/);
	});

	it('documents the item_scores_json shape as an array or an object', () => {
		const grade = sectionOf('match_grade');
		expect(grade).toMatch(/item_scores_json[^\n]*JSON array[^\n]*object/);
	});

	it('documents the partial unique indexes that let a soft-deleted row be replaced', () => {
		expect(sectionOf('match_grade')).toMatch(
			/one live row per \(match_id, source\): unique where deleted_at IS NULL/
		);
		expect(sectionOf('tournament_grade')).toMatch(
			/one live row per \(competition_id, season_id, source\): unique where deleted_at IS NULL/
		);
	});

	it('names the same enum values as src/lib/enums.ts for the scopes', () => {
		const line = model.split('\n').find((l) => l.startsWith('- **Enums**')) ?? '';
		for (const scope of [...COMPETITION_SCOPES, ...MATCH_SCOPES]) {
			expect(line, scope).toContain(`\`${scope}\``);
		}
	});
});

describe('ADR 0006 (import pipeline)', () => {
	const adr = readText('docs/decisions/0006-import-pipeline.md');

	it('is accepted and says what was not verified', () => {
		expect(adr).toMatch(/^Status: accepted/m);
		expect(adr).toMatch(/## Not verified/);
		expect(adr).toMatch(/other form variants are still unchecked against real files/);
	});

	it('names the rules the importer follows', () => {
		for (const rule of [
			'rolled back',
			'savepoint',
			'never half-imported',
			'Cards are never written',
			'BODY_SIZE_LIMIT',
			'UndoBlockedError',
			'import.applied'
		]) {
			expect(adr, rule).toContain(rule);
		}
	});

	it('is backed by the files it names', () => {
		const named: Array<[mention: string, file: string]> = [
			['execute.ts', 'src/lib/server/import/execute.ts'],
			['extract.ts', 'src/lib/server/import/pdf/extract.ts'],
			['limits.ts', 'src/lib/server/import/limits.ts'],
			['0003_import_pipeline', 'drizzle/0003_import_pipeline.sql'],
			['0004_import_raw_rows_kept', 'drizzle/0004_import_raw_rows_kept.sql']
		];
		for (const [mention, file] of named) {
			expect(adr, mention).toContain(mention);
			expect(existsSync(resolve(root, file)), file).toBe(true);
		}
	});
});

describe('ADR 0007 (Excel importer)', () => {
	const adr = readText('docs/decisions/0007-excel-importer.md');

	it('is accepted and says what was not verified', () => {
		expect(adr).toMatch(/^Status: accepted/m);
		expect(adr).toMatch(/## Not verified/);
		expect(adr).toMatch(/no real workbook was read/);
	});

	it('names the rules the importer follows', () => {
		for (const rule of [
			'saxes',
			'unzipper',
			'before anything is inflated',
			'maxOutputLength',
			'excel:<scope>:<season>:<seq>:<n>',
			'import_row (source_key, match_id)',
			'three-way',
			'shifted_kept',
			'tournament_grade',
			'strict candidate',
			'AVERAGE(Nationaal!B3:B21)',
			'match.bulk_edit',
			'UndoBlockedError',
			'No migration'
		]) {
			expect(adr, rule).toContain(rule);
		}
	});

	it('is backed by the files it names', () => {
		for (const file of [
			'src/lib/server/import/xlsx/zip.ts',
			'src/lib/server/import/xlsx/read.ts',
			'src/lib/server/import/excel/grades.ts',
			'src/lib/server/import/excel/link.ts',
			'src/lib/server/import/excel/compare.ts',
			'src/lib/server/import/excel/plan.ts',
			'src/lib/server/import/excel/tournament.ts',
			'src/lib/server/import/excel/ledger.ts',
			'src/lib/server/import/excel/verify.ts',
			'src/lib/server/db/bulk-edit.ts',
			'src/lib/components/NameReview.svelte'
		]) {
			expect(adr, file).toContain(file.split('/').slice(-1)[0]);
			expect(existsSync(resolve(root, file)), file).toBe(true);
		}
	});

	it('adds no migration: the journal still ends at the auth and import steps', () => {
		const journal = JSON.parse(readText('drizzle/meta/_journal.json')) as {
			entries: Array<{ tag: string }>;
		};
		expect(journal.entries.some((entry) => /excel/i.test(entry.tag))).toBe(false);
	});

	it('is pointed to from ADR 0006, IMPORT.md and EXCEL-LAYOUT.md', () => {
		expect(readText('docs/decisions/0006-import-pipeline.md')).toContain('ADR 0007');
		expect(readText('docs/IMPORT.md')).toContain('0007-excel-importer.md');
		expect(readText('docs/EXCEL-LAYOUT.md')).toContain('ADR 0007');
	});

	it('is reflected in the security and deployment notes', () => {
		const security = readText('docs/SECURITY.md');
		expect(security).toContain('.xlsx');
		expect(security).toContain('DOCTYPE');
		expect(security).toContain('macro');
		const deployment = readText('docs/DEPLOYMENT.md');
		expect(deployment).toContain('xlsx/');
	});

	it('no longer suggests exceljs in IMPORT.md', () => {
		const section = readText('docs/IMPORT.md').match(/## Excel import\n([\s\S]*?)\n## /)?.[1] ?? '';
		expect(section).toContain('exceljs');
		expect(section).toContain('is not used');
	});
});

describe('ADR 0009 (RefAssist import)', () => {
	const adr = readText('docs/decisions/0009-refassist-import.md');

	it('is accepted and says what was not verified', () => {
		expect(adr).toMatch(/^Status: accepted/m);
		expect(adr).toMatch(/## Not verified/);
		expect(adr).toMatch(/no real saved page was read/);
	});
});
