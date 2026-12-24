import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Static guard for the production image. Docker is not part of the test run, so this checks the
// Dockerfile text against the runtime contract in deploy/docker-compose.yml. The behavioural
// proof is `docker build` and a container smoke test (see the PR description).
const root = resolve(import.meta.dirname, '../..');
const readText = (file: string) => readFileSync(resolve(root, file), 'utf8');

interface Instruction {
	keyword: string;
	args: string;
	stage: string;
}

/** Splits a Dockerfile into instructions (joins `\` continuations, drops comments). */
function parseDockerfile(source: string): Instruction[] {
	const logical: string[] = [];
	let current = '';
	for (const raw of source.split(/\r?\n/)) {
		const line = raw.trim();
		if (!current && (line === '' || line.startsWith('#'))) continue;
		if (line.startsWith('#')) continue;
		current += (current ? ' ' : '') + line.replace(/\\$/, '').trim();
		if (!line.endsWith('\\')) {
			logical.push(current);
			current = '';
		}
	}

	const instructions: Instruction[] = [];
	let stage = '';
	for (const line of logical) {
		const [keyword, ...rest] = line.split(/\s+/);
		const args = rest.join(' ');
		if (keyword.toUpperCase() === 'FROM') {
			stage = args.match(/\bAS\s+(\S+)/i)?.[1] ?? args;
		}
		instructions.push({ keyword: keyword.toUpperCase(), args, stage });
	}
	return instructions;
}

const instructions = parseDockerfile(readText('Dockerfile'));
const of = (keyword: string) => instructions.filter((i) => i.keyword === keyword);
const runtime = instructions.filter((i) => i.stage === 'runtime');

describe('Dockerfile structure', () => {
	it('is multi-stage, with node 22 on Debian bookworm slim in every stage', () => {
		const froms = of('FROM');
		expect(froms.length).toBeGreaterThanOrEqual(3);
		for (const from of froms) {
			expect(from.args).toMatch(/^node:22-bookworm-slim\b/);
		}
	});

	it('ends in a runtime stage', () => {
		expect(of('FROM').at(-1)?.args).toMatch(/\bAS runtime$/i);
	});

	it('installs production dependencies in their own stage, without scripts or dev packages', () => {
		const install = instructions.find((i) => i.stage === 'prod-deps' && i.keyword === 'RUN');
		expect(install?.args).toMatch(/npm ci/);
		expect(install?.args).toMatch(/--omit=dev/);
		expect(install?.args).toMatch(/--ignore-scripts/);
	});

	it('builds the app in a separate stage', () => {
		const build = instructions.filter((i) => i.stage === 'build' && i.keyword === 'RUN');
		expect(build.map((i) => i.args).join('\n')).toMatch(/npm run build/);
	});

	it('does not install or build anything in the runtime stage', () => {
		for (const instruction of runtime.filter((i) => i.keyword === 'RUN')) {
			expect(instruction.args).not.toMatch(/npm (ci|install|run)/);
		}
	});

	it('takes only node_modules, build and drizzle from earlier stages, never sources or secrets', () => {
		const copies = runtime.filter((i) => i.keyword === 'COPY');
		expect(copies.length).toBeGreaterThan(0);
		for (const copy of copies) {
			expect(copy.args).not.toMatch(/\.env|\bsrc\b|\bdeploy\b|\bdata\b/);
		}
		expect(copies.map((c) => c.args).join('\n')).toMatch(/--from=build \/app\/build \.\/build/);
	});
});

describe('Dockerfile runtime contract', () => {
	const env = Object.fromEntries(
		runtime
			.filter((i) => i.keyword === 'ENV')
			.flatMap((i) => i.args.split(/\s+/))
			.filter((pair) => pair.includes('='))
			.map((pair) => pair.split('=') as [string, string])
	);

	it('sets production defaults', () => {
		expect(env.NODE_ENV).toBe('production');
		expect(env.PORT).toBe('3000');
		expect(env.HOST).toBe('0.0.0.0');
		expect(env.DATABASE_PATH).toBe('/data/app.db');
	});

	it('runs as the non-root node user', () => {
		const users = runtime.filter((i) => i.keyword === 'USER');
		expect(users.length).toBeGreaterThan(0);
		const last = users.at(-1)!.args;
		expect(last).toBe('node');
		expect(last).not.toMatch(/^(root|0)$/);
	});

	it('creates /data owned by node before it becomes a volume', () => {
		const chown = runtime.findIndex(
			(i) =>
				i.keyword === 'RUN' &&
				/mkdir -p \/data/.test(i.args) &&
				/chown node:node \/data/.test(i.args)
		);
		const volume = runtime.findIndex((i) => i.keyword === 'VOLUME' && i.args === '/data');
		const user = runtime.findIndex((i) => i.keyword === 'USER');
		expect(chown, 'mkdir + chown /data').toBeGreaterThanOrEqual(0);
		expect(volume, 'VOLUME /data').toBeGreaterThan(chown);
		expect(user, 'USER node').toBeGreaterThan(chown);
	});

	it('exposes port 3000', () => {
		expect(runtime.some((i) => i.keyword === 'EXPOSE' && i.args === '3000')).toBe(true);
	});

	it('starts the adapter-node output directly, not through npm', () => {
		const cmd = runtime.filter((i) => i.keyword === 'CMD');
		expect(cmd).toHaveLength(1);
		expect(JSON.parse(cmd[0].args)).toEqual(['node', 'build']);
		expect(readText('Dockerfile')).not.toMatch(/npm (run )?start/);
	});

	it('matches deploy/docker-compose.yml (port, database path, data volume, read-only root)', () => {
		const compose = readText('deploy/docker-compose.yml');
		expect(compose).toMatch(/DATABASE_PATH:\s*\/data\/app\.db/);
		expect(compose).toMatch(/-\s*appdata:\/data\b/);
		expect(compose).toMatch(/expose:\s*\n\s*-\s*"3000"/);
		expect(compose).toMatch(/http:\/\/127\.0\.0\.1:3000\/healthz/);
		expect(compose).toMatch(/read_only:\s*true/);
		expect(compose).toMatch(/dockerfile:\s*Dockerfile\b/);
	});

	it('starts Caddy only after the app is healthy, probing quickly while it starts', () => {
		const compose = readText('deploy/docker-compose.yml');
		expect(compose).toMatch(
			/caddy:[\s\S]*?depends_on:\s*\n\s*app:\s*\n\s*condition:\s*service_healthy/
		);
		expect(compose).toMatch(/start_period:\s*30s/);
		expect(compose).toMatch(/start_interval:\s*2s/);
	});

	it('reads the client address from X-Forwarded-For behind Caddy (login rate limiting)', () => {
		const compose = readText('deploy/docker-compose.yml');
		expect(compose).toMatch(/ADDRESS_HEADER:\s*X-Forwarded-For/);
		expect(compose).toMatch(/XFF_DEPTH:\s*"1"/);
		// Caddy replaces the header with the single address Cloudflare reports
		expect(readText('deploy/Caddyfile')).toMatch(
			/header_up X-Forwarded-For \{header\.CF-Connecting-IP\}/
		);
	});

	it('requires APP_SECRET for the app and keeps the container read-only and non-root', () => {
		const compose = readText('deploy/docker-compose.yml');
		expect(compose).toMatch(/APP_SECRET:\s*\$\{APP_SECRET:\?/);
		expect(compose).toMatch(/no-new-privileges:true/);
		expect(compose).not.toMatch(/user:\s*["']?(root|0)\b/);
	});

	it('documents the variables in .env.example', () => {
		const example = readText('.env.example');
		for (const name of [
			'APP_SECRET',
			'ADDRESS_HEADER',
			'XFF_DEPTH',
			'PORT',
			'HOST',
			'DATABASE_PATH'
		]) {
			expect(example, name).toMatch(new RegExp(`^#? ?${name}=`, 'm'));
		}
		expect(example).toMatch(/BACK IT UP/);
		expect(readText('deploy/.env.example')).toMatch(/^APP_SECRET=$/m);
	});
});

describe('.dockerignore', () => {
	const entries = readText('.dockerignore')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'));

	// Each group lists the equivalent spellings; at least one must be present.
	it.each([
		['.git', ['.git']],
		['node_modules', ['node_modules', '**/node_modules']],
		['.env files', ['**/.env*', '.env*']],
		['.env', ['.env', '**/.env*', '.env*']],
		['data/', ['data', 'data/']],
		['import/', ['import', 'import/']],
		['deploy/ (certs, deploy/.env)', ['deploy', 'deploy/']],
		['.claude/', ['.claude', '.claude/']],
		['build output', ['build', 'build/']],
		['.svelte-kit', ['.svelte-kit', '.svelte-kit/']]
	])('keeps %s out of the build context', (_name, spellings) => {
		expect(spellings.some((spelling) => entries.includes(spelling))).toBe(true);
	});

	it('does not exclude anything the image build needs', () => {
		const needed = [
			'package.json',
			'package-lock.json',
			'.npmrc',
			'svelte.config.js',
			'vite.config.ts',
			'tsconfig.json',
			'src',
			'static',
			'drizzle',
			// scripts/build-cli.mjs bundles the owner CLI during `npm run build`
			'scripts'
		];
		for (const path of needed) {
			expect(existsSync(resolve(root, path)), `${path} exists`).toBe(true);
			expect(entries, path).not.toContain(path);
			expect(entries, `${path}/`).not.toContain(`${path}/`);
		}
	});

	it('does not exclude any file the Dockerfile copies from the build context', () => {
		const sources = of('COPY')
			.filter((i) => !i.args.startsWith('--from='))
			.flatMap((i) => i.args.split(/\s+/).slice(0, -1))
			.filter((source) => source !== '.');
		expect(sources.length).toBeGreaterThan(0);
		for (const source of sources) {
			expect(existsSync(resolve(root, source)), `COPY source ${source}`).toBe(true);
			expect(entries, source).not.toContain(source);
		}
	});
});
