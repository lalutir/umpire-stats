import { describe, expect, it } from 'vitest';
import { DEFAULT_DATABASE_PATH, databasePath } from '../../src/lib/server/db/path';

describe('databasePath', () => {
	it('defaults to ./data/app.db', () => {
		expect(DEFAULT_DATABASE_PATH).toBe('./data/app.db');
		expect(databasePath({})).toBe('./data/app.db');
	});

	it('uses DATABASE_PATH when set', () => {
		expect(databasePath({ DATABASE_PATH: '/data/app.db' })).toBe('/data/app.db');
	});

	it('trims the value and falls back when it is blank', () => {
		expect(databasePath({ DATABASE_PATH: '  /data/app.db  ' })).toBe('/data/app.db');
		expect(databasePath({ DATABASE_PATH: '   ' })).toBe('./data/app.db');
		expect(databasePath({ DATABASE_PATH: '' })).toBe('./data/app.db');
	});
});
