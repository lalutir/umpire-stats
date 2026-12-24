// Entry point of `npm run restore:verify` (tsx) and, bundled by scripts/build-cli.mjs, of
// `node build/scripts/restore-verify.js` in the production image. The logic is in
// src/lib/server/restore-verify-cli.ts.
import { runRestoreVerifyCli } from '../src/lib/server/restore-verify-cli';

process.exitCode = runRestoreVerifyCli({
	argv: process.argv.slice(2),
	env: process.env,
	out: (line) => console.log(line),
	err: (line) => console.error(line)
});
