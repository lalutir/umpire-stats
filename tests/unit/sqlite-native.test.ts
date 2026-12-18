import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

// Proves the better-sqlite3 prebuilt binary loads on this platform (CI, Windows, Docker).
describe('better-sqlite3', () => {
	it('opens an in-memory database and answers a query', () => {
		const db = new Database(':memory:');
		try {
			const row = db.prepare('select sqlite_version() as version').get() as { version: string };
			expect(row.version).toMatch(/^\d+\.\d+\.\d+/);
		} finally {
			db.close();
		}
	});
});
