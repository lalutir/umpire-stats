import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { composeArgs, smokeEnv } from '../../scripts/smoke.mjs';

// Static guards for the local production smoke test and its workflow. The behaviour itself needs
// Docker and is proven by .github/workflows/image.yml.
const root = resolve(import.meta.dirname, '../..');
const readText = (file: string) => readFileSync(resolve(root, file), 'utf8');

describe('scripts/smoke.mjs', () => {
	const script = readText('scripts/smoke.mjs');

	it('runs compose under its own project, with both compose files and its own env file', () => {
		const args = composeArgs('/tmp/run/empty.env').map((arg) => arg.replaceAll('\\', '/'));
		expect(args).toEqual([
			'compose',
			'-p',
			'knhb-smoke',
			'--env-file',
			'/tmp/run/empty.env',
			'-f',
			expect.stringMatching(/deploy\/docker-compose\.yml$/),
			'-f',
			expect.stringMatching(/deploy\/docker-compose\.smoke\.yml$/)
		]);
	});

	it('never touches the real certificates or env file, and never starts replication', () => {
		expect(script).not.toMatch(/deploy\/certs|deploy\/\.env/);
		expect(script).not.toMatch(/join\(ROOT, 'deploy', '(certs|\.env)/);
		expect(script).not.toMatch(/'litestream'/);
		// `up` always names its services, so compose cannot start the others
		expect(script).toMatch(/'--build', 'app', 'caddy'/);
		expect(script).toMatch(/'--force-recreate', 'app'/);
		expect(script).not.toMatch(/rejectUnauthorized/);
	});

	it('makes a fresh APP_SECRET of at least 32 characters for every run', () => {
		const first = smokeEnv('/tmp/a');
		expect(first.APP_SECRET!.length).toBeGreaterThanOrEqual(32);
		expect(smokeEnv('/tmp/a').APP_SECRET).not.toBe(first.APP_SECRET);
		expect(first.SMOKE_CERT_DIR).toBe('/tmp/a');
	});

	it('is what npm run smoke runs', () => {
		const { scripts } = JSON.parse(readText('package.json')) as {
			scripts: Record<string, string>;
		};
		expect(scripts.smoke).toBe('node scripts/smoke.mjs');
	});
});

describe('deploy files', () => {
	it('publishes the smoke stack on loopback only', () => {
		const override = readText('deploy/docker-compose.smoke.yml');
		expect(override).toMatch(/ports: !override\s*\n\s*- "127\.0\.0\.1:8443:443"/);
		expect(override).toMatch(/source: \$\{SMOKE_CERT_DIR:\?\}\s*\n\s*target: \/etc\/caddy\/certs/);
	});

	it('keeps the production values in the Caddyfile', () => {
		const caddyfile = readText('deploy/Caddyfile');
		expect(caddyfile).toMatch(/^knhb-statistieken\.lalutir\.com \{/m);
		expect(caddyfile).toMatch(
			/tls \/etc\/caddy\/certs\/origin\.pem \/etc\/caddy\/certs\/origin\.key/
		);
		expect(caddyfile).toMatch(/reverse_proxy app:3000/);
	});

	it.each(['deploy/deploy.sh', 'deploy/backup.sh'])('%s is executable in git', (file) => {
		const entry = execFileSync('git', ['ls-files', '-s', '--', file], {
			cwd: root,
			encoding: 'utf8'
		});
		expect(entry).toMatch(/^100755 /);
	});
});

describe('docs/DEPLOYMENT.md', () => {
	const doc = readText('docs/DEPLOYMENT.md');

	it('documents the smoke command and what a deploy needs because of it', () => {
		expect(doc).toMatch(/^npm run smoke$/m);
		expect(doc).toMatch(/Docker Engine 25/);
		expect(doc).toMatch(/Docker Compose 2\.24\.4/);
		expect(doc).toMatch(/Caddy waits for a healthy app/);
	});
});

describe('.github/workflows/image.yml', () => {
	const workflow = readText('.github/workflows/image.yml');

	it('smoke-tests pushes to main and pull requests', () => {
		expect(workflow).toMatch(/push:\s*\n\s*branches: \[main\]/);
		expect(workflow).toMatch(/pull_request:/);
		expect(workflow).toMatch(/run: npm run smoke/);
	});

	it('uses no secrets and pushes or deploys nothing', () => {
		expect(workflow).toMatch(/permissions:\s*\n\s*contents: read/);
		expect(workflow).not.toMatch(/secrets\.|docker (push|login)|\bssh\b|deploy\.sh/);
	});
});
