// Preloaded with `node --import` in front of scripts/smoke.mjs: stands in for the docker program, so
// the script's exit code and teardown can be tested without Docker. Every call is appended to
// FAKE_DOCKER_LOG. A call fails when its arguments include FAKE_DOCKER_FAIL; "daemon" fails
// `docker version` only.

import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

childProcess.spawn = (command, args) => {
	appendFileSync(process.env.FAKE_DOCKER_LOG, `${JSON.stringify([command, ...args])}\n`);
	const fail = process.env.FAKE_DOCKER_FAIL;
	const failed = fail === 'daemon' ? args.join(' ') === 'version' : args.includes(fail);

	// the certificate container: write the file the script reads next
	const mount = args.find((arg) => arg.endsWith(':/out'));
	if (mount && !failed) writeFileSync(join(mount.slice(0, -':/out'.length), 'origin.pem'), 'fake');

	const child = new EventEmitter();
	setImmediate(() => child.emit('close', failed ? 1 : 0));
	return child;
};
syncBuiltinESMExports();
