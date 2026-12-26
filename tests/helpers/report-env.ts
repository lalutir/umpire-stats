// A migrated database with the international matches of one tournament as the Excel import leaves
// them (countries, category, no date), for the tournament report tests. Names are fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMatch } from '../../src/lib/server/db/matches';
import {
	createTournamentGrade,
	findOrCreateCompetition,
	findOrCreateSeason
} from '../../src/lib/server/import/entities';
import type { RunContext } from '../../src/lib/server/import/runs';
import { createTestDb } from './test-db';

export const SHEET_MATCHES = {
	gerFra: ['Germany', 'France', 'Womens O50'],
	nzlCan50: ['New Zealand', 'Canada', 'Womens IMC O50'],
	nzlCan45: ['New Zealand', 'Canada', 'Womens IMC O45'],
	irlSco: ['Ireland', 'Scotland', 'Mens O50'],
	// the other way round from the report
	irlSco45: ['Ireland', 'Scotland', 'Mens O45'],
	// of the same tournament, but not in the report
	extra: ['Japan', 'Egypt', 'Mens O45']
} as const;

export type SheetMatch = keyof typeof SHEET_MATCHES;

export function createReportEnv() {
	const t = createTestDb();
	const dir = mkdtempSync(join(tmpdir(), 'knhb-report-'));
	let tick = 0;
	const ctx: RunContext = {
		db: t.db,
		now: () => new Date(Date.UTC(2026, 11, 26, 10, 0, 0) + tick++ * 60_000),
		userId: null,
		attachmentsDir: dir
	};
	const now = '2026-12-01T10:00:00.000Z';
	const seasonId = findOrCreateSeason(t.db, '2018-2019', now);
	const competitionId = findOrCreateCompetition(
		t.db,
		'Test Masters Cup',
		seasonId,
		now,
		'international'
	);
	createTournamentGrade(t.db, { competitionId, seasonId, score10: 8.2 }, now);

	const add = (
		home: string,
		away: string,
		category: string,
		extra: Record<string, unknown> = {}
	): string =>
		createMatch(
			t.db,
			{
				seasonId,
				scope: 'international',
				competitionId,
				category,
				homeCountry: home,
				awayCountry: away,
				source: 'excel',
				...extra
			},
			{ now: () => now }
		).id;
	const ids = Object.fromEntries(
		Object.entries(SHEET_MATCHES).map(([key, [home, away, category]]) => [
			key,
			add(home, away, category)
		])
	) as Record<SheetMatch, string>;

	const rows = <T = Record<string, unknown>>(sql: string, ...params: unknown[]) =>
		t.sqlite.prepare(sql).all(...params) as T[];
	return {
		t,
		ctx,
		ids,
		seasonId,
		competitionId,
		add,
		rows,
		match: (id: string) => rows('SELECT * FROM match WHERE id = ?', id)[0],
		count: (table: string, where = '') =>
			rows<{ n: number }>(`SELECT count(*) AS n FROM ${table} ${where}`)[0].n,
		close() {
			t.close();
			rmSync(dir, { recursive: true, force: true });
		}
	};
}
