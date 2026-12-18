import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../drizzle.config';
import { databasePath } from '../../src/lib/server/db/path';

const root = resolve(import.meta.dirname, '../..');

describe('drizzle.config.ts', () => {
	it('targets SQLite with SQL migrations in ./drizzle', () => {
		expect(config.dialect).toBe('sqlite');
		expect(config.out).toBe('./drizzle');
	});

	it('reads the schema from the module that exists in the repo', () => {
		expect(config.schema).toBe('./src/lib/server/db/schema.ts');
		expect(existsSync(resolve(root, config.schema as string))).toBe(true);
	});

	it('points at DATABASE_PATH (default ./data/app.db), the same path the app uses', () => {
		// drizzle-kit's Config type is a union per dialect; read the SQLite shape explicitly.
		const { dbCredentials } = config as { dbCredentials?: { url?: string } };
		expect(dbCredentials?.url).toBe(databasePath());
	});
});
