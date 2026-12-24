// Entry point of `npm run backup` (tsx) and, bundled by scripts/build-cli.mjs, of
// `node build/scripts/backup.js` in the production image. The logic is in src/lib/server/backup-cli.ts.
import { runBackupCli } from '../src/lib/server/backup-cli';

process.exitCode = runBackupCli({
	argv: process.argv.slice(2),
	env: process.env,
	out: (line) => console.log(line),
	err: (line) => console.error(line)
});
