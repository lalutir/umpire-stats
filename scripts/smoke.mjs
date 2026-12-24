// Local production smoke test: `npm run smoke`. Builds the image, starts the app and Caddy from the
// production compose file (plus deploy/docker-compose.smoke.yml) with a throwaway self-signed
// certificate, checks the running stack and removes everything again, including the volumes of
// its own compose project. It needs Docker, network access and a free port 8443, no secrets and no
// npm install. Replication (litestream) is not started.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
// Its own project: `down -v` must never reach the volumes of the real deployment.
const PROJECT = 'knhb-smoke';
const HOSTNAME = 'knhb-statistieken.lalutir.com';
const ORIGIN = `https://${HOSTNAME}`;
const PORT = 8443;
const BACKUP_SCRIPT = join(ROOT, 'deploy', 'backup.sh');

/**
 * The arguments every `docker compose` call starts with. The empty env file of the run keeps
 * compose from picking up the server's env file.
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
		join(ROOT, 'deploy', 'docker-compose.yml'),
		'-f',
		join(ROOT, 'deploy', 'docker-compose.smoke.yml')
	];
}

/**
 * The environment for compose: a fresh random APP_SECRET and placeholders for the replication
 * variables, which compose insists on although that service is never started.
 * @param {string} certDir
 * @returns {Record<string, string | undefined>}
 */
export function smokeEnv(certDir) {
	return {
		...process.env,
		APP_SECRET: randomBytes(48).toString('base64'),
		SMOKE_CERT_DIR: certDir,
		LITESTREAM_ACCESS_KEY_ID: 'smoke-unused',
		LITESTREAM_SECRET_ACCESS_KEY: 'smoke-unused',
		SPACES_BUCKET: 'smoke-unused',
		SPACES_REGION: 'smoke-unused',
		SPACES_ENDPOINT: 'smoke-unused'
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
 * One HTTPS request to Caddy on loopback. The certificate is verified against `ca`, under the
 * production host name.
 * @param {Buffer} ca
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
 * @param {Buffer} ca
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

/** @param {Buffer} ca */
async function checkPages(ca) {
	const html = { accept: 'text/html' };

	const login = await request(ca, '/login', { headers: html });
	assert(login.status === 200, `/login answered ${login.status}`);
	const policies = login.rawHeaders.filter(
		(name, index) => index % 2 === 0 && name.toLowerCase() === 'content-security-policy'
	);
	assert(policies.length === 1, `/login has ${policies.length} Content-Security-Policy headers`);
	assert(login.headers['strict-transport-security'], '/login has no HSTS header');
	passed('/login is 200 with exactly one Content-Security-Policy and HSTS');

	const home = await request(ca, '/', { headers: html });
	assert(
		home.status === 303 && home.headers.location === '/login',
		`/ answered ${home.status}, location ${home.headers.location}`
	);
	passed('/ without a session redirects to /login');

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
 * Two failed logins with a made-up address: a POST that passes the CSRF origin check, takes the
 * client address from the header chain and makes the app write to its database.
 * @param {Buffer} ca
 */
async function failLogins(ca) {
	const body = new URLSearchParams({
		email: 'smoke@example.com',
		password: 'not-the-password'
	}).toString();
	for (const clientAddress of ['192.0.2.10', '198.51.100.20']) {
		const res = await request(ca, '/login?/password', {
			method: 'POST',
			headers: {
				accept: 'text/html',
				origin: ORIGIN,
				'content-type': 'application/x-www-form-urlencoded',
				// Stands in for Cloudflare; Caddy turns it into X-Forwarded-For.
				'cf-connecting-ip': clientAddress
			},
			body
		});
		assert(res.status === 401, `failed login answered ${res.status}, expected 401`);
	}
}

/** Runs inside the app container and prints the failed-login audit rows as JSON. */
const AUDIT_QUERY = `
const Database = require('better-sqlite3');
const db = new Database('/data/app.db', { readonly: true });
const rows = db.prepare("SELECT ip_hash FROM audit_log WHERE action = 'auth.login.password_failed'").all();
console.log(JSON.stringify(rows));
`;

/**
 * Runs `docker` (or `docker compose` of this project), throws on failure, returns captured output.
 * @typedef {(args: string[], options?: { capture?: boolean }) => Promise<string>} Run
 */

/** @param {Run} compose */
async function checkAuditRows(compose) {
	const out = await compose(['exec', '-T', 'app', 'node', '-e', AUDIT_QUERY], { capture: true });
	/** @type {{ ip_hash: string | null }[]} */
	const rows = JSON.parse(out);
	assert(rows.length === 2, `expected 2 failed-login audit rows, found ${rows.length}`);
	assert(
		rows.every((row) => row.ip_hash) && rows[0].ip_hash !== rows[1].ip_hash,
		'the two client addresses did not give two different ip_hash values'
	);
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
 * deploy/backup.sh against the running database, as deploy.sh runs it on the server.
 * @param {string} work
 * @param {AbortSignal} signal
 */
async function checkBackup(work, signal) {
	if (process.platform === 'win32') {
		console.log('skipped: deploy/backup.sh is not run on Windows');
		return;
	}
	const dest = join(work, 'backups');
	const env = { ...process.env, VOLUME: `${PROJECT}_appdata`, DEST: dest };
	const { code } = await exec(BACKUP_SCRIPT, [], { env, signal });
	assert(code === 0, `deploy/backup.sh exited with ${code}`);
	const snapshot = readdirSync(dest).find((name) => /^app-.*\.db\.gz$/.test(name));
	assert(snapshot && statSync(join(dest, snapshot)).size > 0, 'backup.sh wrote no snapshot');
	passed('deploy/backup.sh wrote a database snapshot');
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
	const certDir = join(work, 'certs');
	const envFile = join(work, 'empty.env');
	const env = smokeEnv(certDir);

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
	/** Teardown and diagnostics also run after an interrupt, so they take no signal. */
	const cleanup = (/** @type {string[]} */ args) =>
		exec('docker', [...composeArgs(envFile), ...args], { env });
	const up = ['up', '-d', '--wait', '--wait-timeout', '180'];

	let code = 0;
	let started = false;
	try {
		mkdirSync(certDir);
		writeFileSync(envFile, '');

		// Made in a container, so the host needs no openssl.
		await docker([
			'run',
			'--rm',
			'-v',
			`${certDir}:/out`,
			'alpine:3',
			'sh',
			'-c',
			'apk add --no-cache openssl >/dev/null && openssl req -x509 -newkey rsa:2048 -nodes -days 1 ' +
				`-subj /CN=${HOSTNAME} -addext subjectAltName=DNS:${HOSTNAME} ` +
				'-keyout /out/origin.key -out /out/origin.pem'
		]);
		const ca = readFileSync(join(certDir, 'origin.pem'));

		started = true;
		await compose(['down', '-v', '--remove-orphans']);
		await compose([...up, '--build', 'app', 'caddy']);

		await checkContainer(docker, compose);
		await checkHealthz(ca, signal);
		await checkPages(ca);
		await failLogins(ca);
		await checkAuditRows(compose);
		passed('failed logins are refused with 401 and logged per client address');

		await compose([...up, '--force-recreate', 'app']);
		await checkAuditRows(compose);
		await checkHealthz(ca, signal);
		passed('the database survives recreating the app container');

		await checkBackup(work, signal);
		console.log('Smoke test passed.');
	} catch (error) {
		code = 1;
		console.error(`Smoke test FAILED: ${error instanceof Error ? error.message : error}`);
		if (started) {
			await cleanup(['ps', '-a']);
			await cleanup(['logs', '--no-color']);
		}
	} finally {
		try {
			if (started) {
				const down = await cleanup(['down', '-v', '--remove-orphans']);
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
