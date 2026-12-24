// Local production smoke test: `npm run smoke`. Builds the image, starts the app and Caddy from the
// production compose file (plus scripts/compose.smoke.yml) for the domain "localhost", for which
// Caddy makes its own certificate authority, checks the running stack and removes everything again,
// including the volumes of its own compose project. It needs Docker, network access and free ports
// 8443 and 8080, no secrets, no .env and no npm install.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
// Its own project: `down -v` must never reach the volumes of the real deployment.
const PROJECT = 'knhb-smoke';
const HOSTNAME = 'localhost';
const ORIGIN = `https://${HOSTNAME}`;
const PORT = 8443;
const HTTP_PORT = 8080;
/** Where Caddy keeps the root certificate of its own authority. */
const CADDY_ROOT_CA = '/data/caddy/pki/authorities/local/root.crt';

/**
 * The arguments every `docker compose` call starts with. The empty env file of the run keeps
 * compose from picking up the .env of the checkout.
 * @param {string} envFile
 */
export function composeArgs(envFile) {
	return [
		'compose',
		'-p',
		PROJECT,
		'--env-file',
		envFile,
		'-f',
		join(ROOT, 'docker-compose.yml'),
		'-f',
		join(ROOT, 'scripts', 'compose.smoke.yml')
	];
}

/**
 * The environment for compose: the test domain and a fresh random APP_SECRET. The process
 * environment wins over any env file.
 * @returns {Record<string, string | undefined>}
 */
export function smokeEnv() {
	return {
		...process.env,
		DOMAIN: HOSTNAME,
		APP_SECRET: randomBytes(48).toString('base64'),
		BACKUP_KEEP_DAYS: '14'
	};
}

/**
 * Runs a program and resolves with its exit code and, when captured, its output.
 * @param {string} command
 * @param {string[]} args
 * @param {{ env?: Record<string, string | undefined>, capture?: boolean, signal?: AbortSignal }} [options]
 * @returns {Promise<{ code: number | null, stdout: string, stderr: string }>}
 */
function exec(command, args, { env, capture = false, signal } = {}) {
	return new Promise((done, failed) => {
		const child = spawn(command, args, {
			cwd: ROOT,
			env: /** @type {NodeJS.ProcessEnv} */ (env ?? process.env),
			stdio: ['ignore', capture ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit'],
			signal
		});
		let stdout = '';
		let stderr = '';
		child.stdout?.on('data', (chunk) => (stdout += chunk));
		child.stderr?.on('data', (chunk) => (stderr += chunk));
		child.on('error', failed);
		child.on('close', (code) => done({ code, stdout, stderr }));
	});
}

/**
 * @param {unknown} condition
 * @param {string} message
 * @returns {asserts condition}
 */
function assert(condition, message) {
	if (!condition) throw new Error(message);
}

/** @param {string} message */
function passed(message) {
	console.log(`ok: ${message}`);
}

/**
 * One HTTPS request to Caddy on loopback. The certificate is verified against `ca`.
 * @param {string} ca
 * @param {string} path
 * @param {{ method?: string, headers?: Record<string, string>, body?: string }} [options]
 * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, rawHeaders: string[], body: string }>}
 */
function request(ca, path, { method = 'GET', headers = {}, body } = {}) {
	return new Promise((done, failed) => {
		const req = https.request(
			{
				host: '127.0.0.1',
				port: PORT,
				servername: HOSTNAME,
				ca,
				agent: false,
				path,
				method,
				headers: {
					host: HOSTNAME,
					...headers,
					...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) })
				},
				timeout: 15_000
			},
			(res) => {
				let text = '';
				res.setEncoding('utf8');
				res.on('data', (chunk) => (text += chunk));
				res.on('error', failed);
				res.on('end', () =>
					done({
						status: res.statusCode ?? 0,
						headers: res.headers,
						rawHeaders: res.rawHeaders,
						body: text
					})
				);
			}
		);
		req.on('timeout', () => req.destroy(new Error(`timeout on ${method} ${path}`)));
		req.on('error', failed);
		req.end(body);
	});
}

/**
 * /healthz through Caddy, retried while Caddy (or a recreated app) comes up.
 * @param {string} ca
 * @param {AbortSignal} signal
 */
async function checkHealthz(ca, signal) {
	const deadline = Date.now() + 30_000;
	for (;;) {
		signal.throwIfAborted();
		try {
			const res = await request(ca, '/healthz');
			assert(res.status === 200 && res.body === 'ok', `/healthz answered ${res.status}`);
			break;
		} catch (error) {
			if (Date.now() > deadline) throw error;
			await sleep(1000, undefined, { signal });
		}
	}
	passed('HTTPS /healthz is 200 "ok"');
}

/** @param {string} ca */
async function checkPages(ca) {
	const html = { accept: 'text/html' };

	const login = await request(ca, '/inloggen', { headers: html });
	assert(login.status === 200, `/inloggen answered ${login.status}`);
	const policies = login.rawHeaders.filter(
		(name, index) => index % 2 === 0 && name.toLowerCase() === 'content-security-policy'
	);
	assert(policies.length === 1, `/inloggen has ${policies.length} Content-Security-Policy headers`);
	assert(login.headers['strict-transport-security'], '/inloggen has no HSTS header');
	passed('/inloggen is 200 with exactly one Content-Security-Policy and HSTS');
	assert(
		String(login.headers['x-robots-tag']).includes('noindex'),
		'/inloggen has no X-Robots-Tag noindex'
	);
	passed('/inloggen is marked noindex');

	const oversized = await request(ca, '/inloggen?/wachtwoord', {
		method: 'POST',
		headers: FORM_HEADERS,
		body: `email=${'a'.repeat(32 * 1024)}`
	});
	assert(oversized.status === 413, `an oversized login answered ${oversized.status}`);
	passed('an oversized anonymous login is refused with 413');

	const home = await request(ca, '/', { headers: html });
	assert(
		home.status === 303 && home.headers.location === '/inloggen',
		`/ answered ${home.status}, location ${home.headers.location}`
	);
	passed('/ without a session redirects to /inloggen');

	const old = await request(ca, '/login', { headers: html });
	assert(
		old.status === 308 && old.headers.location === '/inloggen',
		`/login answered ${old.status}, location ${old.headers.location}`
	);
	passed('the old address /login redirects to /inloggen');

	for (const path of ['/manifest.webmanifest', '/service-worker.js']) {
		const res = await request(ca, path);
		assert(res.status === 200, `${path} answered ${res.status}`);
		passed(`${path} is 200`);
	}

	const robots = await request(ca, '/robots.txt');
	assert(robots.status === 200, `/robots.txt answered ${robots.status}`);
	for (const line of ['User-agent: *', 'Disallow: /']) {
		assert(robots.body.split('\n').includes(line), `/robots.txt misses "${line}"`);
	}
	passed('/robots.txt disallows everything');
}

/**
 * The root certificate Caddy made for itself, once it exists.
 * @param {Run} compose
 * @param {AbortSignal} signal
 */
async function readRootCa(compose, signal) {
	const deadline = Date.now() + 30_000;
	for (;;) {
		try {
			const pem = await compose(['exec', '-T', 'caddy', 'cat', CADDY_ROOT_CA], { capture: true });
			assert(pem.includes('BEGIN CERTIFICATE'), 'Caddy has no root certificate');
			return pem;
		} catch (error) {
			if (Date.now() > deadline) throw error;
			await sleep(1000, undefined, { signal });
		}
	}
}

/** Port 80 only redirects to HTTPS. */
async function checkRedirect() {
	/** @type {import('node:http').IncomingMessage} */
	const res = await new Promise((done, failed) => {
		const req = http.request(
			{
				host: '127.0.0.1',
				port: HTTP_PORT,
				path: '/inloggen',
				headers: { host: HOSTNAME },
				agent: false,
				timeout: 15_000
			},
			(response) => {
				response.resume();
				done(response);
			}
		);
		req.on('timeout', () => req.destroy(new Error('timeout on port 80')));
		req.on('error', failed);
		req.end();
	});
	assert(
		res.statusCode === 308 && res.headers.location === `${ORIGIN}/inloggen`,
		`port 80 answered ${res.statusCode}, location ${res.headers.location}`
	);
	passed('http redirects to https');
}

/** The body of a failed login for an account that does not exist. */
const loginBody = (/** @type {string} */ name) =>
	new URLSearchParams({
		email: `${name}@example.com`,
		password: 'not-the-password'
	}).toString();

const FORM_HEADERS = {
	accept: 'text/html',
	origin: ORIGIN,
	'content-type': 'application/x-www-form-urlencoded'
};

/**
 * One failed login from inside the app container: through Caddy (a client with another address
 * than this host), or directly on the app with an X-Forwarded-For of its own, the way Caddy sends
 * it. Prints the status.
 */
const INNER_LOGIN = `
const { TARGET, CA_PEM, BODY, FORWARDED } = process.env;
const caddy = TARGET === 'caddy';
const headers = {
	...${JSON.stringify(FORM_HEADERS)},
	'content-length': Buffer.byteLength(BODY),
	...(caddy ? { host: '${HOSTNAME}' } : { 'x-forwarded-for': FORWARDED })
};
const options = caddy
	? { host: 'caddy', port: 443, servername: '${HOSTNAME}', ca: CA_PEM }
	: { host: '127.0.0.1', port: 3000 };
const req = require(caddy ? 'node:https' : 'node:http').request(
	{ ...options, path: '/inloggen?/wachtwoord', method: 'POST', headers, timeout: 15000 },
	(res) => { res.resume(); console.log(res.statusCode); }
);
req.on('timeout', () => req.destroy(new Error('timeout')));
req.end(BODY);
`;

/**
 * Failed logins that show which client address the app records. Each uses its own email address,
 * so no lock is ever reached. The order of the five is what checkClientAddresses reads.
 * @param {string} ca
 * @param {Run} compose
 */
async function failLogins(ca, compose) {
	// from this host through Caddy, each claiming to be someone else
	for (const [name, claimed] of [
		['smoke-a', '192.0.2.10'],
		['smoke-b', '198.51.100.20']
	]) {
		const res = await request(ca, '/inloggen?/wachtwoord', {
			method: 'POST',
			headers: { ...FORM_HEADERS, 'x-forwarded-for': claimed, 'cf-connecting-ip': claimed },
			body: loginBody(name)
		});
		assert(res.status === 401, `failed login answered ${res.status}, expected 401`);
	}

	for (const [name, target, forwarded] of [
		['smoke-c', 'caddy', ''],
		['smoke-d', 'app', '203.0.113.30'],
		['smoke-e', 'app', '203.0.113.40']
	]) {
		const variables = {
			TARGET: target,
			CA_PEM: ca,
			BODY: loginBody(name),
			FORWARDED: forwarded
		};
		const flags = Object.entries(variables).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
		const status = await compose(['exec', '-T', ...flags, 'app', 'node', '-e', INNER_LOGIN], {
			capture: true
		});
		assert(status.trim() === '401', `failed login (${name}) answered ${status.trim()}`);
	}
}

/** Runs inside the app container and prints the failed-login audit rows as JSON. */
const AUDIT_QUERY = `
const Database = require('better-sqlite3');
const db = new Database('/data/app.db', { readonly: true });
const rows = db.prepare("SELECT ip_hash FROM audit_log WHERE action = 'auth.login.password_failed' ORDER BY rowid").all();
console.log(JSON.stringify(rows));
`;

/**
 * Runs `docker` (or `docker compose` of this project), throws on failure, returns captured output.
 * @typedef {(args: string[], options?: { capture?: boolean }) => Promise<string>} Run
 */

/** @param {Run} compose */
async function readAuditRows(compose) {
	const out = await compose(['exec', '-T', 'app', 'node', '-e', AUDIT_QUERY], { capture: true });
	/** @type {{ ip_hash: string | null }[]} */
	const rows = JSON.parse(out);
	assert(rows.length === 5, `expected 5 failed-login audit rows, found ${rows.length}`);
	return rows;
}

/** @param {Run} compose */
async function checkClientAddresses(compose) {
	const [spoofA, spoofB, inside, directA, directB] = (await readAuditRows(compose)).map(
		(row) => row.ip_hash
	);
	assert(spoofA && inside && directA && directB, 'a failed login has no client address hash');
	assert(spoofA === spoofB, 'a made-up client address changed what the app recorded');
	assert(inside !== spoofA, 'Caddy does not pass on the address of the client');
	assert(directA !== directB, 'the app does not read the client address from X-Forwarded-For');
	passed('failed logins are refused with 401 and logged with the real client address');
}

/**
 * The snapshot the app wrote at start-up, as a path in the container.
 * @param {Run} compose
 */
async function findSnapshot(compose) {
	const out = await compose(['exec', '-T', 'app', 'ls', '/data/backups'], { capture: true });
	const name = out
		.split('\n')
		.map((line) => line.trim())
		.find((line) => /^knhb-\d{4}-\d{2}-\d{2}\.db$/.test(line));
	assert(name, 'no snapshot in /data/backups');
	passed(`the app wrote /data/backups/${name}`);
	return `/data/backups/${name}`;
}

/**
 * @param {Run} docker
 * @param {Run} compose
 */
async function checkContainer(docker, compose) {
	const id = (await compose(['ps', '-q', 'app'], { capture: true })).trim();
	assert(id, 'no app container');
	const [info] = JSON.parse(await docker(['inspect', id], { capture: true }));
	assert(info.State.Health?.Status === 'healthy', 'the app container is not healthy');
	assert(info.HostConfig.ReadonlyRootfs === true, 'the root filesystem is not read-only');
	const data = info.Mounts.find(
		(/** @type {{ Destination: string }} */ mount) => mount.Destination === '/data'
	);
	assert(data?.Name === `${PROJECT}_appdata`, `/data is not the volume ${PROJECT}_appdata`);
	passed('app container is healthy, read-only, with its own volume on /data');

	const uid = (await compose(['exec', '-T', 'app', 'id', '-u'], { capture: true })).trim();
	assert(/^\d+$/.test(uid) && uid !== '0', `the app runs as uid ${uid}`);
	passed(`app runs as uid ${uid}, not root`);

	// The node user owns its home folder, so only a read-only root can refuse this.
	const write = await compose(
		['exec', '-T', 'app', 'sh', '-c', 'touch /home/node/smoke-probe 2>&1 || true'],
		{ capture: true }
	);
	assert(/read-only file system/i.test(write), 'writing outside /data and /tmp was not refused');
	passed('writing to the root filesystem is refused');

	await compose(['exec', '-T', 'app', 'test', '-f', '/data/app.db']);
	passed('the database is at /data/app.db');
}

/**
 * @param {Run} docker
 * @param {Run} compose
 */
async function checkCaddyContainer(docker, compose) {
	const id = (await compose(['ps', '-q', 'caddy'], { capture: true })).trim();
	assert(id, 'no caddy container');
	const [info] = JSON.parse(await docker(['inspect', id], { capture: true }));
	assert(info.HostConfig.ReadonlyRootfs === true, "Caddy's root filesystem is not read-only");
	assert(
		info.HostConfig.CapDrop?.some((/** @type {string} */ cap) => /^(CAP_)?ALL$/.test(cap)),
		'Caddy keeps its default capabilities'
	);
	passed('Caddy is read-only with all capabilities dropped');
}

/**
 * The backup commands as DEPLOYMENT.md gives them: a snapshot of the running app, a restore that
 * is refused while it runs and succeeds once it is stopped.
 * @param {Run} compose
 * @param {(args: string[]) => Promise<{ code: number | null, stderr: string }>} attempt
 * @param {string} snapshot
 */
async function checkRestore(compose, attempt, snapshot) {
	await compose(['exec', '-T', 'app', 'node', 'build/scripts/backup.js', 'backup']);
	const restore = ['run', '--rm', '--no-deps', '-T', 'app', 'node', 'build/scripts/backup.js'];
	const refused = await attempt([...restore, 'restore', snapshot]);
	assert(
		refused.code === 1 && /stop eerst de app/.test(refused.stderr),
		`restore while the app runs exited with ${refused.code}`
	);
	passed('restore is refused while the app runs');
	await compose(['stop', 'app']);
	await compose([...restore, 'restore', snapshot]);
	passed('restore succeeds while the app is stopped');
}

async function main() {
	for (const args of [['compose', 'version'], ['version']]) {
		const probe = await exec('docker', args, { capture: true }).catch(() => null);
		if (probe?.code !== 0) {
			console.error(
				`Docker not available: \`docker ${args.join(' ')}\` failed. Install Docker with the Compose plugin and start it.`
			);
			if (probe) console.error(probe.stderr.trim());
			return 1;
		}
	}

	const abort = new AbortController();
	const stop = () => abort.abort(new Error('interrupted'));
	process.on('SIGINT', stop);
	process.on('SIGTERM', stop);
	const { signal } = abort;

	const work = mkdtempSync(join(tmpdir(), 'knhb-smoke-'));
	const envFile = join(work, 'empty.env');
	const env = smokeEnv();

	/** @type {Run} */
	const docker = async (args, { capture = false } = {}) => {
		const result = await exec('docker', args, { env, capture, signal });
		assert(
			result.code === 0,
			`docker ${args.join(' ')} exited with ${result.code}\n${result.stderr}`
		);
		return result.stdout;
	};
	/** @type {Run} */
	const compose = (args, options) => docker([...composeArgs(envFile), ...args], options);
	/**
	 * A compose call that may fail: resolves with its exit code. Teardown and diagnostics pass no
	 * signal, so they also run after an interrupt.
	 * @param {string[]} args
	 * @param {{ capture?: boolean, signal?: AbortSignal }} [options]
	 */
	const attempt = (args, options) =>
		exec('docker', [...composeArgs(envFile), ...args], { env, ...options });
	const up = ['up', '-d', '--wait', '--wait-timeout', '180'];

	let code = 0;
	let started = false;
	try {
		writeFileSync(envFile, '');

		started = true;
		await compose(['down', '-v', '--remove-orphans']);
		await compose([...up, '--build']);

		await checkContainer(docker, compose);
		await checkCaddyContainer(docker, compose);
		const ca = await readRootCa(compose, signal);
		await checkHealthz(ca, signal);
		await checkRedirect();
		await checkPages(ca);
		await failLogins(ca, compose);
		await checkClientAddresses(compose);
		const snapshot = await findSnapshot(compose);

		await compose([...up, '--force-recreate', 'app']);
		await readAuditRows(compose);
		await findSnapshot(compose);
		await checkHealthz(ca, signal);
		passed('the database and snapshots survive recreating the app container');

		await checkRestore(compose, (args) => attempt(args, { capture: true, signal }), snapshot);
		await compose([...up, 'app']);
		await checkHealthz(ca, signal);
		passed('the app runs on the restored database');
		console.log('Smoke test passed.');
	} catch (error) {
		code = 1;
		console.error(`Smoke test FAILED: ${error instanceof Error ? error.message : error}`);
		if (started) {
			await attempt(['ps', '-a']);
			await attempt(['logs', '--no-color']);
		}
	} finally {
		try {
			if (started) {
				const down = await attempt(['down', '-v', '--remove-orphans']);
				assert(down.code === 0, `docker compose down exited with ${down.code}`);
			}
			rmSync(work, { recursive: true, force: true });
		} catch (error) {
			code = 1;
			console.error(
				`Teardown failed: ${error instanceof Error ? error.message : error}. ` +
					`Clean up with: docker compose -p ${PROJECT} down -v (temporary files: ${work})`
			);
		}
	}
	return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = await main();
}
