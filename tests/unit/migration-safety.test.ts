import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
	findDestructiveStatements,
	scanMigrationFolder,
	unmarkedDestructiveStatements
} from '../helpers/migration-safety';

const migrationsFolder = resolve(import.meta.dirname, '../../drizzle');
const kinds = (sql: string) => unmarkedDestructiveStatements(sql).map((f) => f.kind);

describe('destructive SQL detector', () => {
	it.each([
		['DROP TABLE x;', 'DROP TABLE'],
		['drop table if exists "x";', 'DROP TABLE'],
		['DROP\n\tTABLE `x`;', 'DROP TABLE'],
		['ALTER TABLE x DROP COLUMN y;', 'ALTER TABLE DROP'],
		['alter table "x" drop y;', 'ALTER TABLE DROP'],
		['ALTER TABLE main.x\n  DROP COLUMN y;', 'ALTER TABLE DROP'],
		['DROP COLUMN y;', 'DROP COLUMN'],
		['DELETE FROM x;', 'DELETE FROM'],
		['delete from x where id = 1;', 'DELETE FROM'],
		['DELETE\n  FROM x;', 'DELETE FROM']
	])('flags %j', (sql, kind) => {
		expect(kinds(sql)).toEqual([kind]);
	});

	it('reports one finding for ALTER TABLE ... DROP COLUMN, with the starting line', () => {
		const findings = findDestructiveStatements('SELECT 1;\n\nALTER TABLE x DROP COLUMN y;');
		expect(findings).toEqual([{ line: 3, kind: 'ALTER TABLE DROP', allowed: false }]);
	});

	it('does not flag harmless statements', () => {
		const sql = [
			'CREATE TABLE a (id text PRIMARY KEY NOT NULL);',
			'ALTER TABLE a ADD COLUMN b text;',
			'ALTER TABLE a RENAME COLUMN b TO c;',
			'CREATE INDEX i ON a (c);',
			'DROP INDEX i;',
			'DROP TRIGGER IF EXISTS t;',
			'INSERT INTO a (id) SELECT id FROM a;',
			'UPDATE a SET c = NULL;'
		].join('\n');
		expect(kinds(sql)).toEqual([]);
	});

	it('does not flag trigger text such as BEFORE DELETE ON or ON DELETE restrict', () => {
		const sql = [
			'CREATE TRIGGER "audit_log_no_delete" BEFORE DELETE ON "audit_log" BEGIN',
			"  SELECT RAISE(ABORT, 'audit_log is append-only');",
			'END;',
			'CREATE TABLE b (a_id text REFERENCES a(id) ON DELETE restrict);'
		].join('\n');
		expect(kinds(sql)).toEqual([]);
	});

	it('ignores keywords inside comments and string literals', () => {
		const sql = [
			'-- DROP TABLE x',
			'/* DELETE FROM x;',
			'   DROP COLUMN y */',
			"INSERT INTO t (v) VALUES ('DELETE FROM x; DROP TABLE y');",
			"INSERT INTO t (v) VALUES ('it''s a DROP TABLE');",
			'SELECT "DROP TABLE" FROM t;'
		].join('\n');
		expect(kinds(sql)).toEqual([]);
	});

	it('still flags the statement after a comment or string on earlier lines', () => {
		const sql = "-- harmless\nINSERT INTO t VALUES ('a');\n/* c */ DELETE FROM t;";
		expect(findDestructiveStatements(sql)).toEqual([
			{ line: 3, kind: 'DELETE FROM', allowed: false }
		]);
	});
});

describe('allow-destructive marker', () => {
	it('accepts a marker with a reason on the same line', () => {
		const sql = 'DROP TABLE x; -- allow-destructive: rebuilt as __new_x';
		expect(findDestructiveStatements(sql)).toEqual([
			{ line: 1, kind: 'DROP TABLE', allowed: true, reason: 'rebuilt as __new_x' }
		]);
	});

	it('accepts a marker on the line directly above', () => {
		const sql = '-- allow-destructive: table rebuild\nDROP TABLE x;';
		expect(unmarkedDestructiveStatements(sql)).toEqual([]);
	});

	it('works with the statement-breakpoint comments drizzle-kit writes', () => {
		const sql = [
			'PRAGMA foreign_keys=OFF;--> statement-breakpoint',
			'CREATE TABLE `__new_x` (`id` text PRIMARY KEY NOT NULL);',
			'--> statement-breakpoint',
			'INSERT INTO `__new_x`(`id`) SELECT `id` FROM `x`;',
			'--> statement-breakpoint',
			'-- allow-destructive: __new_x holds every row of x, renamed back below',
			'DROP TABLE `x`;',
			'--> statement-breakpoint',
			'ALTER TABLE `__new_x` RENAME TO `x`;'
		].join('\n');
		expect(unmarkedDestructiveStatements(sql)).toEqual([]);
	});

	it('rejects an empty or missing reason', () => {
		expect(kinds('-- allow-destructive:\nDROP TABLE x;')).toEqual(['DROP TABLE']);
		expect(kinds('-- allow-destructive:   \nDROP TABLE x;')).toEqual(['DROP TABLE']);
		expect(kinds('DROP TABLE x; -- allow-destructive:')).toEqual(['DROP TABLE']);
		expect(kinds('-- allow-destructive\nDROP TABLE x;')).toEqual(['DROP TABLE']);
	});

	it('rejects a marker two lines above', () => {
		expect(kinds('-- allow-destructive: reason\n\nDROP TABLE x;')).toEqual(['DROP TABLE']);
	});

	it('rejects a marker below the statement', () => {
		expect(kinds('DROP TABLE x;\n-- allow-destructive: reason')).toEqual(['DROP TABLE']);
	});

	it('does not count a marker inside a block comment or a string literal', () => {
		expect(kinds('/* allow-destructive: reason */\nDROP TABLE x;')).toEqual(['DROP TABLE']);
		expect(kinds('/*\n-- allow-destructive: reason\n*/ DROP TABLE x;')).toEqual(['DROP TABLE']);
		expect(kinds("SELECT '-- allow-destructive: reason'; DROP TABLE x;")).toEqual(['DROP TABLE']);
	});

	it('covers only one statement: the second of two is still flagged', () => {
		const sql = '-- allow-destructive: first only\nDROP TABLE a;\nDROP TABLE b;';
		expect(findDestructiveStatements(sql).map((f) => [f.line, f.allowed])).toEqual([
			[2, true],
			[3, false]
		]);
		const sameLine = '-- allow-destructive: one\nDROP TABLE a; DROP TABLE b;';
		expect(findDestructiveStatements(sameLine).map((f) => f.allowed)).toEqual([true, false]);
	});

	it('covers two statements when each has its own marker', () => {
		const sql = [
			'-- allow-destructive: a',
			'DROP TABLE a;',
			'-- allow-destructive: b',
			'DROP TABLE b;'
		].join('\n');
		expect(unmarkedDestructiveStatements(sql)).toEqual([]);
	});
});

describe('committed migrations', () => {
	it('contains no unmarked destructive statement', () => {
		expect(scanMigrationFolder(migrationsFolder)).toEqual({});
	});

	it('really scans something: the folder has the committed migrations', () => {
		const files = readdirSync(migrationsFolder).filter((name) => name.endsWith('.sql'));
		expect(files.length).toBeGreaterThanOrEqual(2);
	});
});

describe('scanMigrationFolder negative control', () => {
	const dir = mkdtempSync(join(tmpdir(), 'knhb-migration-safety-'));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	it('flags a synthetic table rebuild and passes the same rebuild once marked', () => {
		const rebuild = [
			'CREATE TABLE `__new_x` (`id` text PRIMARY KEY NOT NULL);',
			'INSERT INTO `__new_x`(`id`) SELECT `id` FROM `x`;',
			'DROP TABLE `x`;',
			'ALTER TABLE `__new_x` RENAME TO `x`;'
		];
		writeFileSync(join(dir, '0002_rebuild.sql'), rebuild.join('\n'));
		writeFileSync(
			join(dir, '0003_rebuild_marked.sql'),
			rebuild.toSpliced(2, 0, '-- allow-destructive: rebuild keeps every row').join('\n')
		);
		writeFileSync(join(dir, 'notes.txt'), 'DROP TABLE x;');

		expect(scanMigrationFolder(dir)).toEqual({
			'0002_rebuild.sql': [{ line: 3, kind: 'DROP TABLE', allowed: false }]
		});
	});

	it('returns nothing for a folder that does not exist', () => {
		expect(scanMigrationFolder(join(dir, 'missing'))).toEqual({});
	});
});
