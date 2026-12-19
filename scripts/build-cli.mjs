// Bundles the owner-creation command for the production image: one JavaScript file that needs only
// the runtime dependencies already in node_modules (they stay external). `npm run build` runs this
// after `vite build` (adapter-node empties build/ first, so it has to come second).
//
//   node scripts/build-cli.mjs [outfile]      default: build/scripts/create-user.js
import { build } from 'esbuild';

const outfile = process.argv[2] ?? 'build/scripts/create-user.js';

await build({
	entryPoints: ['scripts/create-user.ts'],
	outfile,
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
