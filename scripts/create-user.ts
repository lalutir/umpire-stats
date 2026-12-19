// Entry point of `npm run user:create` (tsx) and, bundled by scripts/build-cli.mjs, of
// `node build/scripts/create-user.js` in the production image. The logic is in src/lib/server/auth/cli.ts.
import { createProcessIo, runCreateUser } from '../src/lib/server/auth/cli';

process.exitCode = await runCreateUser({
	argv: process.argv.slice(2),
	io: createProcessIo(process),
	env: process.env
});
