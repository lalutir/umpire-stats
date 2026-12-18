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

	it('marks user:create as arriving with the auth step', () => {
		const line = section.split('\n').find((l) => l.includes('user:create'));
		expect(line).toMatch(/coming with the auth step/i);
		expect(scripts['user:create']).toBeUndefined();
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
	it('is accepted and names every public path of the scaffold', () => {
		const adr = readText('docs/decisions/0004-public-routes.md');
		expect(adr).toMatch(/^Status: accepted/m);
		for (const path of ['/healthz', '/manifest.webmanifest', '/icons/', '/service-worker.js']) {
			expect(adr, path).toContain(`\`${path}\``);
		}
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

	it('lists every table the first migration creates under "What exists in the schema"', () => {
		const sql = readText('drizzle/0000_initial_schema.sql');
		const tables = [...sql.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1]);
		expect(tables).toHaveLength(12);
		const section = model.match(/## What exists in the schema\n([\s\S]*?)\n## /)?.[1] ?? '';
		for (const table of tables) expect(section, table).toContain(`\`${table}\``);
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
