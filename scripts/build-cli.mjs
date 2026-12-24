// Bundles the operator commands (owner creation, backup, restore and restore check) for the production image: one
// JavaScript file each that needs only the runtime dependencies already in node_modules (they stay
// external). `npm run build` runs this after `vite build` (adapter-node empties build/ first, so it
// has to come second).
//
//   node scripts/build-cli.mjs [outfile]      default: build/scripts/create-user.js
//
// backup.js and restore-verify.js go into the same folder.
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const outfile = process.argv[2] ?? 'build/scripts/create-user.js';

for (const [entry, target] of [
	['scripts/create-user.ts', outfile],
	['scripts/backup.ts', join(dirname(outfile), 'backup.js')],
	['scripts/restore-verify.ts', join(dirname(outfile), 'restore-verify.js')]
]) {
	await build({
		entryPoints: [entry],
		outfile: target,
		bundle: true,
		platform: 'node',
		format: 'esm',
		target: 'node22',
		// drizzle-orm, better-sqlite3, @node-rs/argon2 and zod are runtime dependencies of the image
		packages: 'external',
		// this project's own tsconfig, whatever the working directory or a parent folder holds
		tsconfig: 'tsconfig.json',
		logLevel: 'warning'
	});
}
