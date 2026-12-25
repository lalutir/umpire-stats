import { execFileSync, spawnSync } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase, openDatabase } from '../../src/lib/server/db/client';

// The owner CLI has to run outside Vite: with tsx in development and as one bundled file in the
// production image. These tests build the bundle (into .svelte-kit/, which git ignores) and run
// both entry points without a terminal, where the command must refuse.
const root = resolve(import.meta.dirname, '../..');
const bundle = join(root, '.svelte-kit', 'test-cli', 'create-user.js');
const backupBundle = join(root, '.svelte-kit', 'test-cli', 'backup.js');
const verifyBundle = join(root, '.svelte-kit', 'test-cli', 'restore-verify.js');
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
		expect(result.stderr).toMatch(/interactieve terminal/);
		expect(result.stdout).toBe('');
		// refused before touching the database: no file was created
		expect(existsSync(join(workDir, 'app.db'))).toBe(false);
	});

	it('prints usage and exits with 2 without an email, and refuses a password argument', () => {
		expect(run([bundle]).status).toBe(2);
		const withPassword = run([bundle, 'owner@example.test', '--password=Wolkenkrabber-fiets-42']);
		expect(withPassword.status).toBe(2);
		expect(withPassword.stderr).toMatch(/Gebruik/);
		expect(withPassword.stderr).not.toContain('Wolkenkrabber');
	});

	it('rejects a malformed email', () => {
		const result = run([bundle, 'not-an-email']);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/e-mailadres/);
	});
});

describe('the bundled backup command', () => {
	it('writes a snapshot and restores it, with the migrations of the working directory', () => {
		const file = join(workDir, 'backup-test', 'app.db');
		const db = openDatabase(join(workDir, 'seed.db'));
		migrateDatabase(db);
		db.$client.close();
		mkdirSync(dirname(file));
		copyFileSync(join(workDir, 'seed.db'), file);
		const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DATABASE_PATH: file };
		const command = (...args: string[]) =>
			spawnSync(process.execPath, [backupBundle, ...args], {
				cwd: root,
				encoding: 'utf8',
				timeout: 60_000,
				env
			});

		const backup = command('backup');
		expect(backup.status, backup.stderr).toBe(0);
		const [snapshot] = readdirSync(join(workDir, 'backup-test', 'backups'));
		const restore = command('restore', join(workDir, 'backup-test', 'backups', snapshot));
		expect(restore.status, restore.stderr).toBe(0);
		expect(restore.stdout).toContain('pre-restore-');
		expect(command().status).toBe(2);
	}, 60_000);

	it('is the command DEPLOYMENT.md gives', () => {
		const deployment = readFileSync(join(root, 'docs', 'DEPLOYMENT.md'), 'utf8');
		expect(deployment).toContain('node build/scripts/backup.js restore');
	});
});

describe('the restore check command', () => {
	it('explains wrong usage, bundled and with tsx', () => {
		for (const args of [[verifyBundle], [tsxCli, 'scripts/restore-verify.ts']]) {
			const result = run(args);
			expect(result.status, result.stderr).toBe(2);
			expect(result.stderr).toContain('restore:verify <back-upbestand>');
		}
	}, 60_000);

	it('checks a real backup from the bundled file', () => {
		const db = openDatabase(join(workDir, 'app.db'));
		migrateDatabase(db);
		db.$client.exec(`VACUUM INTO '${join(workDir, 'verify.db').replaceAll("'", "''")}'`);
		db.$client.close();

		const result = run([verifyBundle, join(workDir, 'verify.db')]);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout).toContain('(integrity_check): ok');
		expect(result.stdout).toContain('resultaat: ok');
	}, 60_000);

	it('is the command DEPLOYMENT.md gives', () => {
		const deployment = readFileSync(join(root, 'docs', 'DEPLOYMENT.md'), 'utf8');
		expect(deployment).toContain('node build/scripts/restore-verify.js /data/backups/');
	});
});

describe('the development entry point of the backup command (tsx)', () => {
	it('loads by relative imports and explains wrong usage', () => {
		const result = run([tsxCli, 'scripts/backup.ts']);
		expect(result.status, result.stderr).toBe(2);
		expect(result.stderr).toContain('Gebruik');
	}, 60_000);
});

describe('the development entry point (tsx)', () => {
	it('loads the TypeScript source by relative imports and refuses without a terminal', () => {
		const result = run([tsxCli, 'scripts/create-user.ts', 'owner@example.test']);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/interactieve terminal/);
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

describe('the PDF check command (tsx)', () => {
	const check = (args: string[]) => run([tsxCli, 'scripts/check-pdfs.ts', ...args]);

	it('explains wrong usage in Dutch and exits with 2', () => {
		for (const args of [[], [workDir, '--csv']]) {
			const result = check(args);
			expect(result.status, result.stderr).toBe(2);
			expect(result.stderr).toContain('Gebruik: npm run pdf:check -- <map>');
		}
	}, 60_000);

	it('prints a Dutch summary for a folder without PDFs', () => {
		const folder = join(workDir, 'no-pdfs');
		mkdirSync(folder, { recursive: true });
		const result = check([folder]);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout).toContain('Bestanden: 0');
		expect(result.stdout).not.toMatch(/[{}]|"files"/);
	}, 60_000);

	it('says in Dutch that it failed for a folder that does not exist, and exits with 1', () => {
		const result = check([join(workDir, 'absent')]);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/^fout: /);
	}, 60_000);
});
