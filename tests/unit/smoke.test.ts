import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { composeArgs, smokeEnv } from '../../scripts/smoke.mjs';
import { nl } from '../../src/lib/i18n/nl';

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
			expect.stringMatching(/\/docker-compose\.yml$/),
			'-f',
			expect.stringMatching(/scripts\/compose\.smoke\.yml$/)
		]);
	});

	it('never reads the .env of the checkout and keeps certificate verification on', () => {
		expect(script).not.toMatch(/join\(ROOT, '\.env/);
		expect(script).not.toMatch(/rejectUnauthorized/);
		expect(script).toMatch(/'--force-recreate', 'app'/);
	});

	it('uses the domain localhost and a fresh APP_SECRET of at least 32 characters', () => {
		const first = smokeEnv();
		expect(first.DOMAIN).toBe('localhost');
		expect(first.APP_SECRET!.length).toBeGreaterThanOrEqual(32);
		expect(smokeEnv().APP_SECRET).not.toBe(first.APP_SECRET);
	});

	it('looks for the Dutch refusal that restore prints while the app runs', () => {
		const phrase = 'stop eerst de app';
		expect(nl.cli.restore.inUse).toContain(phrase);
		expect(script).toContain(`/${phrase}/.test(refused.stderr)`);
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
		const override = readText('scripts/compose.smoke.yml');
		expect(override).toMatch(
			/ports: !override\s*\n\s*- ['"]127\.0\.0\.1:8443:443['"]\s*\n\s*- ['"]127\.0\.0\.1:8080:80['"]/
		);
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

	it('deploys and updates with the files of the repo root, without extra flags', () => {
		expect(doc).toMatch(/^docker compose up -d --build$/m);
		expect(doc).not.toMatch(/docker compose[^\n`]* (-f\s+\S*\.ya?ml|--env-file)/);
		expect(doc).not.toMatch(/deploy\/(docker-compose|Caddyfile|\.env|certs|backup\.sh|deploy\.sh)/);
	});

	it('says that the off-site copy holds the snapshots and the imported originals', () => {
		expect(doc).toMatch(/app:\/data\/backups/);
		expect(doc).toMatch(/app:\/data\/attachments/);
		expect(doc).toMatch(/DNS only/);
	});
});

describe('.github/workflows/image.yml', () => {
	const workflow = readText('.github/workflows/image.yml');

	it('smoke-tests pushes to main and pull requests', () => {
		expect(workflow).toMatch(/push:\s*\n\s*branches: \[main\]/);
		expect(workflow).toMatch(/pull_request:/);
		expect(workflow).toMatch(/run: npm run smoke/);
	});

	it('validates the compose file, the Caddyfile and the workflows', () => {
		expect(workflow).toMatch(/docker compose config --quiet/);
		expect(workflow).toMatch(/caddy validate/);
		expect(workflow).toMatch(/actionlint:[\d.]+@sha256:[0-9a-f]{64}/);
	});

	it('uses no secrets and pushes or deploys nothing', () => {
		expect(workflow).toMatch(/permissions:\s*\n\s*contents: read/);
		expect(workflow).not.toMatch(/secrets\.|docker (push|login)|\bssh\b/);
	});
});

describe('workflows and Dependabot', () => {
	it.each(['ci.yml', 'image.yml'])('%s pins every action to a commit', (name) => {
		const workflow = readText(`.github/workflows/${name}`);
		const uses = [...workflow.matchAll(/uses: (\S+)/g)].map((match) => match[1]);
		expect(uses.length).toBeGreaterThan(0);
		for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);
		expect(workflow).toMatch(/^concurrency:/m);
		expect(workflow).toContain('node-version-file: .nvmrc');
		expect(workflow).toContain('persist-credentials: false');
	});

	it('updates npm, the images and the actions, but not Node on its own', () => {
		const dependabot = readText('.github/dependabot.yml');
		for (const ecosystem of ['npm', 'docker', 'docker-compose', 'github-actions']) {
			expect(dependabot).toContain(`package-ecosystem: ${ecosystem}\n`);
		}
		expect(dependabot).toMatch(/dependency-name: node\n/);
	});
});
