// The upgrade that adds the note tables, on a populated database of the version before it: notes
// are copied, and no existing row changes. All names are fictional.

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

describe('upgrading to the note tables', () => {
	it('copies the live notes and leaves grades, revisions and matches unchanged', () => {
		dir = mkdtempSync(join(tmpdir(), 'knhb-notes-upgrade-'));
		const before = join(dir, 'drizzle');
		cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
		const journalFile = join(before, 'meta', '_journal.json');
		const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
			entries: { tag: string }[];
		};
		journal.entries = journal.entries.filter((entry) => entry.tag < '0007');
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
		const matchRow = (deletedAt: string | null) =>
			rawInsert(t.sqlite, 'match', {
				season_id: seasonId,
				scope: 'national',
				deleted_at: deletedAt
			});
		const live = matchRow(null);
		const gone = matchRow('2026-09-01T10:00:00.000Z');
		const grade = (matchId: string, source: string, note: string | null, deletedAt?: string) =>
			rawInsert(t.sqlite, 'match_grade', {
				match_id: matchId,
				source,
				score_10: 8,
				note,
				author_name: 'Carla Proef',
				submitted_at: '2026-09-02T08:00:00.000Z',
				deleted_at: deletedAt ?? null
			});
		const copied = grade(live, 'coach', 'Goed\ngedaan');
		grade(live, 'self', '  \n ');
		grade(live, 'partner', null);
		grade(live, 'home_team', 'Ingetrokken', '2026-09-03T08:00:00.000Z');
		const ofDeleted = grade(gone, 'self', 'Van verwijderde wedstrijd');
		rawInsert(t.sqlite, 'tournament_grade', {
			competition_id: competitionId,
			season_id: seasonId,
			score_10: 7,
			note: 'Toernooinotitie'
		});
		rawInsert(t.sqlite, 'match_revision', {
			match_id: live,
			revision_no: 1,
			snapshot_json: '{}',
			reason: 'create'
		});

		const rows = () =>
			['match', 'match_grade', 'tournament_grade', 'match_revision'].map((table) =>
				t.sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all()
			);
		const untouched = rows();
		migrateDatabase(t.db, MIGRATIONS_FOLDER);

		// later migrations may add columns to these tables; what was there stays as it was
		expect(rows()).toMatchObject(untouched);
		expect(
			t.sqlite
				.prepare('SELECT id, body, author_name, authored_at, edited_at FROM match_note ORDER BY id')
				.all()
		).toEqual(
			[
				{ id: copied, body: 'Goed\ngedaan' },
				{ id: ofDeleted, body: 'Van verwijderde wedstrijd' }
			]
				// ids made in the same millisecond do not sort in the order they were made
				.sort((a, b) => a.id.localeCompare(b.id))
				.map((row) => ({
					...row,
					author_name: 'Carla Proef',
					authored_at: '2026-09-02T08:00:00.000Z',
					edited_at: null
				}))
		);
		expect(t.sqlite.prepare('SELECT body FROM tournament_note').all()).toEqual([
			{ body: 'Toernooinotitie' }
		]);
	});
});
