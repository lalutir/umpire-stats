import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The owner CLI has to run outside Vite: with tsx in development and as one bundled file in the
// production image. These tests build the bundle (into .svelte-kit/, which git ignores) and run
// both entry points without a terminal, where the command must refuse.
const root = resolve(import.meta.dirname, '../..');
const bundle = join(root, '.svelte-kit', 'test-cli', 'create-user.js');
const tsxCli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');

let workDir: string;
beforeAll(() => {
	workDir = mkdtempSync(join(tmpdir(), 'knhb-cli-bundle-'));
	execFileSync(process.execPath, ['scripts/build-cli.mjs', bundle], { cwd: root, stdio: 'pipe' });
}, 60_000);
afterAll(() => {
	rmSync(workDir, { recursive: true, force: true });
	rmSync(join(root, '.svelte-kit', 'test-cli'), { recursive: true, force: true });
});

/** Runs a command with stdin closed (not a terminal) and a throwaway database path. */
function run(args: string[]) {
	const result = spawnSync(process.execPath, args, {
		cwd: root,
		input: '',
		encoding: 'utf8',
		timeout: 60_000,
		env: {
			PATH: process.env.PATH,
			SystemRoot: process.env.SystemRoot,
			DATABASE_PATH: join(workDir, 'app.db')
		}
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('the bundled CLI (what the production image runs)', () => {
	it('is one JavaScript file that keeps runtime packages external and has no Vite aliases', () => {
		const text = readFileSync(bundle, 'utf8');
		for (const external of ['drizzle-orm', 'better-sqlite3', '@node-rs/argon2', 'zod']) {
			expect(text, external).toContain(`"${external}`);
		}
		expect(text).not.toMatch(/from "\$(lib|app|env)\//);
		// the source files are bundled in, not imported at run time
		expect(text).not.toMatch(/from "\.\.?\/(src|lib)\//);
		expect(text).toContain('runCreateUser');
	});

	it('loads (bare imports resolve) and refuses without a terminal, with a non-zero exit', () => {
		const result = run([bundle, 'owner@example.test']);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/interactive terminal/);
		expect(result.stdout).toBe('');
		// refused before touching the database: no file was created
		expect(existsSync(join(workDir, 'app.db'))).toBe(false);
	});

	it('prints usage and exits with 2 without an email, and refuses a password argument', () => {
		expect(run([bundle]).status).toBe(2);
		const withPassword = run([bundle, 'owner@example.test', '--password=Wolkenkrabber-fiets-42']);
		expect(withPassword.status).toBe(2);
		expect(withPassword.stderr).toMatch(/Usage/);
		expect(withPassword.stderr).not.toContain('Wolkenkrabber');
	});

	it('rejects a malformed email', () => {
		const result = run([bundle, 'not-an-email']);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/email/);
	});
});

describe('the development entry point (tsx)', () => {
	it('loads the TypeScript source by relative imports and refuses without a terminal', () => {
		const result = run([tsxCli, 'scripts/create-user.ts', 'owner@example.test']);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/interactive terminal/);
	}, 60_000);
});

describe('package.json, the build and the documented command agree', () => {
	const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
		scripts: Record<string, string>;
	};

	it('has npm scripts for the command and for bundling it into the build', () => {
		expect(pkg.scripts['user:create']).toBe('tsx scripts/create-user.ts');
		expect(pkg.scripts['build:cli']).toBe('node scripts/build-cli.mjs');
		// vite build first (adapter-node empties build/), then the bundle
		expect(pkg.scripts.build).toBe('vite build && npm run build:cli');
	});

	it('writes the bundle to the path DEPLOYMENT.md tells the owner to run', () => {
		const script = readFileSync(join(root, 'scripts', 'build-cli.mjs'), 'utf8');
		const defaultOutfile = script.match(/process\.argv\[2\] \?\? '([^']+)'/)?.[1];
		expect(defaultOutfile).toBe('build/scripts/create-user.js');

		const deployment = readFileSync(join(root, 'docs', 'DEPLOYMENT.md'), 'utf8');
		expect(deployment).toContain(`node ${defaultOutfile} `);
	});

	it('copies scripts/ into the build stage of the image and runs the build there', () => {
		const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
		expect(dockerfile).toMatch(/COPY \. \./);
		expect(dockerfile).toMatch(/RUN npm run build/);
		expect(readFileSync(join(root, '.dockerignore'), 'utf8')).not.toMatch(/^scripts\/?$/m);
	});
});
