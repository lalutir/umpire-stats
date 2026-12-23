// A migrated database and a clock that moves one minute per call, for the RefAssist import tests.
// The clock starts on 14 September 2026.

import {
	applyRefassistRun,
	createRefassistRun,
	previewRefassistRun
} from '../../src/lib/server/import/refassist/lifecycle';
import type { RunContext } from '../../src/lib/server/import/runs';
import { NO_DECISIONS, type Decisions } from '../../src/lib/server/import/types';
import { pageBytes } from './refassist-page';
import { createTestDb } from './test-db';

export function createRefassistEnv() {
	const t = createTestDb();
	let tick = 0;
	const ctx: RunContext = {
		db: t.db,
		now: () => new Date(Date.UTC(2026, 8, 14, 10, 0, 0) + tick++ * 60_000),
		userId: null,
		attachmentsDir: 'unused'
	};
	const count = (table: string, where = '') =>
		(t.sqlite.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).get() as { n: number }).n;
	const upload = (...cards: string[]) =>
		createRefassistRun(ctx, { name: 'aanwijzingen.htm', bytes: pageBytes(...cards) });
	return {
		t,
		ctx,
		count,
		upload,
		rows: <T = Record<string, unknown>>(sql: string, ...params: unknown[]) =>
			t.sqlite.prepare(sql).all(...params) as T[],
		preview: (runId: string, decisions: Decisions = NO_DECISIONS) =>
			previewRefassistRun(t.db, runId, decisions, ctx.now().toISOString()).outcome,
		apply: (runId: string, decisions: Decisions = NO_DECISIONS) =>
			applyRefassistRun(ctx, runId, decisions),
		/** Uploads a page and confirms it with the given decisions. */
		importPage(cards: string[], decisions: Decisions = NO_DECISIONS) {
			const { runId, closed } = upload(...cards);
			if (!closed) applyRefassistRun(ctx, runId, decisions);
			return runId;
		},
		snapshot: () => ({
			match: count('match'),
			revisions: count('match_revision'),
			person: count('person'),
			person_alias: count('person_alias'),
			team: count('team'),
			venue: count('venue'),
			competition: count('competition')
		})
	};
}
