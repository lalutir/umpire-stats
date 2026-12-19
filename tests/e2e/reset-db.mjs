// Runs before the production server starts: removes the end-to-end database and its WAL files so
// every run begins empty (the server then applies the migrations itself). The path comes from
// DATABASE_PATH, set by playwright.config.ts; this script refuses to guess one.
import { rmSync } from 'node:fs';

const file = process.env.DATABASE_PATH;
if (!file || file === ':memory:') {
	console.error('reset-db: DATABASE_PATH is not set to a file');
	process.exit(1);
}
for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
