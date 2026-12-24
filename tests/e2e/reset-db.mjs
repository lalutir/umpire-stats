// Runs before the production server starts: removes the end-to-end database, its WAL files and the
// snapshots next to it, so every run begins empty (the server then applies the migrations itself).
// The path comes from DATABASE_PATH, set by playwright.config.ts; this script refuses to guess one.
import { mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const file = process.env.DATABASE_PATH;
if (!file || file === ':memory:') {
	console.error('reset-db: DATABASE_PATH is not set to a file');
	process.exit(1);
}
for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
// SQLite does not create the folder. Snapshots are only cleared in the folder that belongs to these
// tests, never next to another database.
mkdirSync(dirname(file), { recursive: true });
if (basename(dirname(file)) === 'knhb-statistieken-e2e') {
	rmSync(join(dirname(file), 'backups'), { recursive: true, force: true });
}
