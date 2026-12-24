import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Exit code and teardown of `npm run smoke`, with a fake docker (tests/helpers/fake-docker.mjs).
// The checks against a real stack need Docker and run in .github/workflows/image.yml.
const root = resolve(import.meta.dirname, '../..');
const fakeDocker = pathToFileURL(join(root, 'tests/helpers/fake-docker.mjs')).href;

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'knhb-smoke-test-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function smoke(fail: string) {
	const log = join(dir, 'docker.log');
	const result = spawnSync(
		process.execPath,
		['--import', fakeDocker, join(root, 'scripts/smoke.mjs')],
		{
			encoding: 'utf8',
			timeout: 20_000,
			// the script's temporary folder lands in `dir`
			env: {
				...process.env,
				TMPDIR: dir,
				TEMP: dir,
				TMP: dir,
				FAKE_DOCKER_LOG: log,
				FAKE_DOCKER_FAIL: fail
			}
		}
	);
	const calls = existsSync(log)
		? readFileSync(log, 'utf8')
				.trim()
				.split('\n')
				.map((line) => JSON.parse(line) as string[])
		: [];
	const leftovers = readdirSync(dir).filter((name) => name !== 'docker.log');
	return { status: result.status, stderr: result.stderr, calls, leftovers };
}

/** The compose subcommand and its arguments, for calls that run against the smoke project. */
const composeCommands = (calls: string[][]) =>
	calls
		.filter((call) => call.includes('knhb-smoke'))
		.map((call) => call.slice(call.lastIndexOf('-f') + 2).join(' '));

describe('npm run smoke', () => {
	it.each(['compose', 'daemon'])('exits 1 and creates nothing when the %s probe fails', (probe) => {
		const run = smoke(probe);
		expect(run.status).toBe(1);
		expect(run.stderr).toContain('Docker not available');
		expect(run.calls.length).toBeLessThanOrEqual(2);
		expect(run.leftovers).toEqual([]);
	});

	it('exits 1 without touching a stack when the certificate cannot be made', () => {
		const run = smoke('alpine:3');
		expect(run.status).toBe(1);
		expect(run.stderr).toContain('Smoke test FAILED');
		expect(composeCommands(run.calls)).toEqual([]);
		expect(run.leftovers).toEqual([]);
	});

	it('exits 1, shows the logs and tears the stack down when it does not come up', () => {
		const run = smoke('up');
		expect(run.status).toBe(1);
		expect(run.stderr).toContain('Smoke test FAILED');
		expect(composeCommands(run.calls)).toEqual([
			'down -v --remove-orphans',
			'up -d --wait --wait-timeout 180 --build app caddy',
			'ps -a',
			'logs --no-color',
			'down -v --remove-orphans'
		]);
		expect(run.leftovers).toEqual([]);
	});

	it('exits 1 and says how to clean up when the teardown fails', () => {
		const run = smoke('down');
		expect(run.status).toBe(1);
		expect(run.stderr).toContain('Teardown failed');
		expect(run.stderr).toContain('docker compose -p knhb-smoke down -v');
	});
});
