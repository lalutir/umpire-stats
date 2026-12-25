// The upgrade that adds tournaments, on a populated database of the version before it: existing
// rows keep what they had. All names are fictional.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../src/lib/server/db/client';
import { createFileTestDb, MIGRATIONS_FOLDER, rawInsert } from '../helpers/test-db';

let dir: string | undefined;
let close: (() => void) | undefined;
afterEach(() => {
	close?.();
	if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('upgrading to tournaments', () => {
	it('leaves existing rows unchanged', () => {
		dir = mkdtempSync(join(tmpdir(), 'knhb-tournament-upgrade-'));
		const before = join(dir, 'drizzle');
		cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
		const journalFile = join(before, 'meta', '_journal.json');
		const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
			entries: { tag: string }[];
		};
		journal.entries = journal.entries.filter((entry) => entry.tag < '0011');
		writeFileSync(journalFile, JSON.stringify(journal));

		const t = createFileTestDb({ migrate: false });
		close = t.close;
		migrateDatabase(t.db, before);
		const seasonId = rawInsert(t.sqlite, 'season', { label: '2026-2027' });
		const competitionId = rawInsert(t.sqlite, 'competition', {
			name: 'Proef Cup',
			season_id: seasonId,
			scope: 'international'
		});
		rawInsert(t.sqlite, 'match', { season_id: seasonId, scope: 'national', round: 'Finale' });
		rawInsert(t.sqlite, 'tournament_grade', {
			competition_id: competitionId,
			season_id: seasonId,
			score_10: 7
		});

		const rows = () =>
			['match', 'tournament_grade', 'competition'].map((table) =>
				t.sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all()
			);
		const untouched = rows();
		migrateDatabase(t.db, MIGRATIONS_FOLDER);

		expect(rows()).toMatchObject(untouched);
		expect(t.sqlite.prepare('SELECT tournament_id, tournament_day_id FROM match').all()).toEqual([
			{ tournament_id: null, tournament_day_id: null }
		]);
		expect(t.sqlite.pragma('foreign_key_check')).toEqual([]);
		for (const column of ['tournament_id', 'tournament_day_id']) {
			expect(() => t.sqlite.prepare(`UPDATE match SET ${column} = 'missing'`).run()).toThrow(
				/FOREIGN KEY/
			);
		}
	});
});
