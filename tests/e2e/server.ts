// A second production server that a test can stop and start: stopping it is what "no connection"
// means for the service worker, whose own requests context.setOffline() does not reliably cover.
// It uses the same database as the main server and `node build` must already have run (the main
// webServer of playwright.config.ts does that). No ADDRESS_HEADER: the worker's requests carry no
// per-test headers.

import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { E2E_APP_SECRET } from './constants';

export function testServer(port: number, buildDir = 'build') {
	const origin = `http://127.0.0.1:${port}`;
	let child: ChildProcess | undefined;

	async function start(): Promise<void> {
		child = spawn(process.execPath, [buildDir], {
			stdio: ['ignore', 'ignore', 'inherit'],
			env: {
				...process.env,
				PORT: String(port),
				HOST: '127.0.0.1',
				ORIGIN: origin,
				ATTACHMENTS_DIR: join(tmpdir(), 'knhb-statistieken-e2e-attachments'),
				BODY_SIZE_LIMIT: '80M',
				APP_SECRET: E2E_APP_SECRET
			}
		});
		const deadline = Date.now() + 30_000;
		for (;;) {
			if (child.exitCode !== null) throw new Error(`The server on port ${port} stopped`);
			const up = await fetch(`${origin}/healthz`).then(
				(response) => response.ok,
				() => false
			);
			if (up) return;
			if (Date.now() > deadline) throw new Error(`No server on port ${port}`);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}

	async function stop(): Promise<void> {
		if (!child || child.exitCode !== null) return;
		const exited = once(child, 'exit');
		child.kill();
		await exited;
		child = undefined;
	}

	return { origin, start, stop };
}
