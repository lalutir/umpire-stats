import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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
