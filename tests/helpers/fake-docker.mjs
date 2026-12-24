// Preloaded with `node --import` in front of scripts/smoke.mjs: stands in for the docker program, so
// the script's exit code and teardown can be tested without Docker. Every call is appended to
// FAKE_DOCKER_LOG. A call fails when its arguments include FAKE_DOCKER_FAIL; "daemon" fails
// `docker version` only.

import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

childProcess.spawn = (command, args) => {
	appendFileSync(process.env.FAKE_DOCKER_LOG, `${JSON.stringify([command, ...args])}\n`);
	const fail = process.env.FAKE_DOCKER_FAIL;
	const failed = fail === 'daemon' ? args.join(' ') === 'version' : args.includes(fail);

	const child = new EventEmitter();
	setImmediate(() => child.emit('close', failed ? 1 : 0));
	return child;
};
syncBuiltinESMExports();
