// A migrated in-memory database, a temp folder for the stored originals and a clock that moves one
// minute per call, for the Excel importer's integration tests.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyExcelRun, createExcelRun } from '../../src/lib/server/import/excel/lifecycle';
import type { RunContext } from '../../src/lib/server/import/runs';
import { NO_DECISIONS, type Decisions } from '../../src/lib/server/import/types';
import { createTestDb, type TestDb } from './test-db';

export interface ExcelEnv {
	t: TestDb;
	dir: string;
	ctx: RunContext;
	count(table: string, where?: string): number;
	rows<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[];
	/** The row counts the idempotency tests compare. */
	snapshot(): Record<string, number>;
	/** Uploads a workbook and confirms it with the given decisions. Returns the run id. */
	importWorkbook(bytes: Uint8Array, decisions?: Decisions, name?: string): string;
	close(): void;
}

export function createExcelEnv(): ExcelEnv {
	const t = createTestDb();
	const dir = mkdtempSync(join(tmpdir(), 'knhb-excel-'));
	let tick = 0;
	const ctx: RunContext = {
		db: t.db,
		now: () => new Date(Date.UTC(2026, 8, 14, 10, 0, 0) + tick++ * 60_000),
		userId: null,
		attachmentsDir: dir
	};
	const count = (table: string, where = '') =>
		(t.sqlite.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).get() as { n: number }).n;
	return {
		t,
		dir,
		ctx,
		count,
		rows: <T>(sql: string, ...params: unknown[]) => t.sqlite.prepare(sql).all(...params) as T[],
		snapshot: () => ({
			match: count('match'),
			match_grade: count('match_grade'),
			tournament_grade: count('tournament_grade'),
			person: count('person'),
			person_alias: count('person_alias'),
			attachment: count('attachment'),
			match_revision: count('match_revision'),
			competition: count('competition')
		}),
		importWorkbook(bytes, decisions = NO_DECISIONS, name = 'sheet.xlsx') {
			const { runId, closed } = createExcelRun(ctx, { name, bytes });
			if (!closed) applyExcelRun(ctx, runId, decisions);
			return runId;
		},
		close() {
			t.close();
			rmSync(dir, { recursive: true, force: true });
		}
	};
}
