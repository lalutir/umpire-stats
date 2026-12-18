import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CLAUDE.md rule 1: data is kept forever, "delete" means set deleted_at. This is a static guard
// over the database layer: no SQL delete, no drizzle delete call, no delete-like export. Tests,
// the SQL migrations and docs are outside the scan (tests clean up their own throwaway databases).
const dbFolder = resolve(import.meta.dirname, '../../src/lib/server/db');
const files = readdirSync(dbFolder, { recursive: true, encoding: 'utf8' })
	.filter((name) => name.endsWith('.ts'))
	.map((name) => ({ name, text: readFileSync(join(dbFolder, name), 'utf8') }));

describe('no hard delete in src/lib/server/db', () => {
	it('scans the real modules', () => {
		const names = files.map((file) => file.name);
		for (const expected of ['schema.ts', 'client.ts', 'matches.ts', 'revisions.ts']) {
			expect(names).toContain(expected);
		}
	});

	it('contains no DELETE FROM, not even in a comment', () => {
		const offenders = files.filter((file) => /\bdelete\s+from\b/i.test(file.text));
		expect(offenders.map((file) => file.name)).toEqual([]);
	});

	it('contains no drizzle .delete( call', () => {
		const offenders = files.filter((file) => /\.delete\s*\(/.test(file.text));
		expect(offenders.map((file) => file.name)).toEqual([]);
	});

	it('exports no function that deletes, removes or purges (only soft delete and its read helper)', () => {
		const exported: string[] = [];
		for (const file of files) {
			for (const match of file.text.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)) {
				exported.push(match[1]);
			}
		}
		expect(exported.length).toBeGreaterThan(10);
		const suspicious = exported.filter(
			(name) =>
				/delete|remove|purge|destroy|drop|truncate/i.test(name) &&
				!/^(softDelete\w*|notDeleted)$/.test(name)
		);
		expect(suspicious).toEqual([]);
	});

	it('detects what it is meant to detect (self check of the patterns)', () => {
		expect(/\bdelete\s+from\b/i.test('db.run(`DELETE\n  FROM match`)')).toBe(true);
		expect(/\.delete\s*\(/.test('db.delete(match).run()')).toBe(true);
		expect(/\.delete\s*\(/.test('softDeleteMatch(db, id)')).toBe(false);
	});
});
