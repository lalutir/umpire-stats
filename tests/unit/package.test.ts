import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const readText = (file: string) => readFileSync(resolve(root, file), 'utf8');

interface PackageJson {
	type?: string;
	private?: boolean;
	engines?: { node?: string };
	scripts: Record<string, string>;
	dependencies: Record<string, string>;
	devDependencies: Record<string, string>;
}

interface Lockfile {
	lockfileVersion: number;
	packages: Record<
		string,
		{
			version?: string;
			resolved?: string;
			integrity?: string;
			hasInstallScript?: boolean;
			libc?: string[];
		}
	>;
}

const pkg = JSON.parse(readText('package.json')) as PackageJson;
const lock = JSON.parse(readText('package-lock.json')) as Lockfile;
const installedVersion = (name: string) => lock.packages[`node_modules/${name}`]?.version ?? '';

/** "^2.70.4" -> [2, 70, 4]; also handles "~5.9.3" and "2.70.4". */
function parseVersion(spec: string): [number, number, number] {
	const match = spec.match(/(\d+)\.(\d+)\.(\d+)/);
	if (!match) throw new Error(`Cannot parse version "${spec}"`);
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

describe('package.json scripts', () => {
	it.each([
		'dev',
		'build',
		'preview',
		'check',
		'lint',
		'format',
		'test',
		'test:e2e',
		'db:generate',
		'db:migrate',
		'icons:generate',
		'user:create',
		'build:cli'
	])('defines "%s"', (name) => {
		expect(pkg.scripts[name], name).toBeTruthy();
	});

	it('lint runs both Prettier (check only) and ESLint', () => {
		expect(pkg.scripts.lint).toMatch(/prettier --check/);
		expect(pkg.scripts.lint).toMatch(/eslint/);
	});

	it('format writes with Prettier', () => {
		expect(pkg.scripts.format).toMatch(/prettier --write/);
	});

	it('runs unit tests with Vitest and end-to-end tests with Playwright', () => {
		expect(pkg.scripts.test).toMatch(/vitest run/);
		expect(pkg.scripts['test:e2e']).toMatch(/playwright test/);
	});

	it('builds the owner CLI as part of the production build', () => {
		expect(pkg.scripts.build).toMatch(/vite build/);
		expect(pkg.scripts.build).toMatch(/build:cli/);
		expect(pkg.scripts['build:cli']).toMatch(/scripts\/build-cli\.mjs/);
		expect(pkg.scripts['user:create']).toMatch(/^tsx scripts\/create-user\.ts/);
		expect(pkg.scripts['restore:verify']).toBe('tsx scripts/restore-verify.ts');
	});

	it('uses the Drizzle CLI for migrations', () => {
		expect(pkg.scripts['db:generate']).toMatch(/drizzle-kit generate/);
		expect(pkg.scripts['db:migrate']).toMatch(/drizzle-kit migrate/);
	});
});

describe('package.json project fields', () => {
	it('is private and an ES module project', () => {
		expect(pkg.private).toBe(true);
		expect(pkg.type).toBe('module');
	});

	it('requires Node 22 or newer, like .nvmrc and the Docker image', () => {
		expect(pkg.engines?.node).toMatch(/^>=22\./);
		expect(readText('.nvmrc').trim()).toMatch(/^22\.\d+$/);
	});

	it('has the database packages as runtime dependencies and the CLI as a dev dependency', () => {
		expect(pkg.dependencies['better-sqlite3']).toBeTruthy();
		expect(pkg.dependencies['drizzle-orm']).toBeTruthy();
		expect(pkg.devDependencies['drizzle-kit']).toBeTruthy();
	});
});

describe('stack pins (docs/decisions/0001-stack.md)', () => {
	// npm "latest" is SvelteKit 3, adapter-node 6 and TypeScript 7; the scaffold deliberately
	// stays on a coherent SvelteKit 2 set. A drift here needs a reviewed upgrade, not a bump.
	it('uses SvelteKit 2.70 or newer 2.x', () => {
		const [major, minor] = parseVersion(pkg.devDependencies['@sveltejs/kit']);
		expect(major).toBe(2);
		expect(minor).toBeGreaterThanOrEqual(70);
	});

	it('uses adapter-node 5.5 or newer 5.x (adapter-node 6 needs Kit 3)', () => {
		const [major, minor] = parseVersion(pkg.devDependencies['@sveltejs/adapter-node']);
		expect(major).toBe(5);
		expect(minor).toBeGreaterThanOrEqual(5);
	});

	it('uses TypeScript 5 or 6, within what typescript-eslint supports (not 7)', () => {
		const [major] = parseVersion(pkg.devDependencies['typescript']);
		expect([5, 6]).toContain(major);
	});

	it('uses Svelte 5 and Vite 7', () => {
		expect(parseVersion(pkg.devDependencies['svelte'])[0]).toBe(5);
		expect(parseVersion(pkg.devDependencies['vite'])[0]).toBe(7);
	});

	// ADR 0001, "Dependencies added by the auth step": each has a one-line reason there.
	it('has the auth dependencies: argon2 and zod at runtime, tsx and esbuild for the CLI', () => {
		expect(pkg.dependencies['@node-rs/argon2']).toBeTruthy();
		expect(pkg.dependencies['zod']).toBeTruthy();
		expect(pkg.devDependencies['tsx']).toBeTruthy();
		expect(pkg.devDependencies['esbuild']).toBeTruthy();
		// One validation library only, and no OTP or QR library (TOTP is on node:crypto).
		const all = { ...pkg.dependencies, ...pkg.devDependencies };
		expect(all['valibot']).toBeUndefined();
		for (const name of ['otplib', 'otpauth', 'speakeasy', 'qrcode']) {
			expect(all[name], name).toBeUndefined();
		}
	});

	it('keeps esbuild on the 0.25 copy drizzle-kit already hoists, so there is no extra copy', () => {
		expect(parseVersion(pkg.devDependencies['esbuild'])).toEqual([0, 25, 12]);
		expect(parseVersion(installedVersion('esbuild'))[1]).toBe(25);
	});

	it('explains each auth dependency in ADR 0001', () => {
		const adr = readText('docs/decisions/0001-stack.md');
		const section =
			adr.match(/### Dependencies added by the auth step\n([\s\S]*?)\n### /)?.[1] ?? '';
		for (const name of ['@node-rs/argon2', 'zod', 'tsx', 'esbuild']) {
			expect(section, name).toContain(`\`${name}\``);
		}
	});
});

// ADR 0001, "Dependency added by the Excel import step": one XML parser, no spreadsheet library.
describe('Excel import dependencies', () => {
	it('has saxes as an exact runtime dependency and no spreadsheet or ZIP library', () => {
		expect(pkg.dependencies['saxes']).toBe('6.0.0');
		const all = { ...pkg.dependencies, ...pkg.devDependencies };
		// exceljs pulls unzipper (high advisory); SheetJS on npm has open advisories; the ZIP
		// container is read in src/lib/server/import/xlsx/zip.ts on node:zlib.
		for (const name of ['exceljs', 'xlsx', 'jszip', 'unzipper', 'fflate', 'adm-zip', 'node-xlsx']) {
			expect(all[name], name).toBeUndefined();
		}
	});

	it('explains saxes in ADR 0001', () => {
		const adr = readText('docs/decisions/0001-stack.md');
		const section =
			adr.match(/### Dependency added by the Excel import step\n([\s\S]*?)\n### /)?.[1] ?? '';
		expect(section).toContain('`saxes`');
		expect(section).toContain('exceljs');
		expect(section).toContain('unzipper');
	});

	it('records saxes and xmlchars in the lockfile without an install script', () => {
		for (const name of ['saxes', 'xmlchars']) {
			const entry = lock.packages[`node_modules/${name}`];
			expect(entry, name).toBeDefined();
			expect(entry.hasInstallScript, name).toBeFalsy();
		}
		expect(installedVersion('saxes')).toBe('6.0.0');
	});
});

describe('RefAssist import dependencies', () => {
	it('has htmlparser2 as an exact runtime dependency, explained in ADR 0001', () => {
		expect(pkg.dependencies['htmlparser2']).toBe('12.0.0');
		expect(installedVersion('htmlparser2')).toBe('12.0.0');
		expect(lock.packages['node_modules/htmlparser2'].hasInstallScript).toBeFalsy();
		expect(readText('docs/decisions/0001-stack.md')).toContain('`htmlparser2`');
	});
});

describe('package-lock.json', () => {
	const installed = (name: string) => lock.packages[`node_modules/${name}`];

	it('uses lockfile v3 and pins SvelteKit and adapter-node to the chosen majors', () => {
		expect(lock.lockfileVersion).toBe(3);
		expect(parseVersion(installed('@sveltejs/kit').version ?? '')[0]).toBe(2);
		expect(parseVersion(installed('@sveltejs/adapter-node').version ?? '')[0]).toBe(5);
		expect(parseVersion(installed('typescript').version ?? '')[0]).toBeLessThan(7);
	});

	// The lockfile is created on Windows. `npm ci` on Linux (CI and the Docker build) needs the
	// Linux builds of the native optional dependencies to be recorded in it.
	it.each([
		'@rollup/rollup-linux-x64-gnu',
		'@esbuild/linux-x64',
		'@img/sharp-linux-x64',
		'@img/sharp-libvips-linux-x64',
		// The Docker image runs on Linux x64 (glibc): argon2 needs this binary to be recorded.
		'@node-rs/argon2-linux-x64-gnu'
	])('records the Linux optional binary %s', (name) => {
		expect(installed(name), name).toBeDefined();
	});

	// The Docker image is Debian (glibc): the gnu build is the one that gets loaded there.
	it('records the glibc build of the argon2 binary for Linux x64', () => {
		expect(installed('@node-rs/argon2-linux-x64-gnu').libc).toEqual(['glibc']);
	});

	// .npmrc keeps install scripts off (ADR 0001). The password hashing package must work without
	// them: it ships prebuilt binaries as optional packages and needs no install step.
	it('does not need an install script for argon2, zod or the optional argon2 binaries', () => {
		const names = Object.keys(lock.packages).filter((path) =>
			/node_modules\/(@node-rs\/argon2(-[\w-]+)?|zod)$/.test(path)
		);
		expect(names).toContain('node_modules/@node-rs/argon2');
		expect(names).toContain('node_modules/zod');
		for (const path of names) expect(lock.packages[path].hasInstallScript, path).toBeFalsy();
	});

	it('records better-sqlite3 and drizzle-orm', () => {
		expect(installed('better-sqlite3')).toBeDefined();
		expect(installed('drizzle-orm')).toBeDefined();
	});

	it('takes every package from the npm registry with an integrity hash', () => {
		const entries = Object.entries(lock.packages).filter(([path]) => path !== '');
		const bad = entries
			.filter(([, entry]) => {
				// Workspace links have no `resolved` URL; none exist in this repo.
				return !entry.resolved?.startsWith('https://registry.npmjs.org/') || !entry.integrity;
			})
			.map(([path]) => path);
		expect(bad).toEqual([]);
	});
});

// Acceptance criterion: no install scripts are enabled in .npmrc. npm ci runs no third party code
// (the native modules arrive as prebuilt optional packages), also with the new argon2 dependency.
describe('.npmrc', () => {
	const lines = readText('.npmrc')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'));

	it('keeps ignore-scripts on', () => {
		expect(lines).toContain('ignore-scripts=true');
	});

	it('enables no script and no other install hook anywhere', () => {
		expect(lines.filter((line) => /scripts?\s*=\s*(false|0)/i.test(line))).toEqual([]);
		expect(
			lines.filter((line) => /enable-pre-post-scripts|unsafe-perm|foreground-scripts/i.test(line))
		).toEqual([]);
	});
});
