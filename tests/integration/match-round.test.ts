// The round of a cup or championship match: the match form, the revision history and a restore,
// and the migration that added the column to a filled database.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FIELD_NAMES, parseMatchForm } from '../../src/lib/match-form';
import { migrateDatabase, openDatabase } from '../../src/lib/server/db/client';
import { createMatch, restoreRevision, updateMatch } from '../../src/lib/server/db/matches';
import { latestRevision } from '../../src/lib/server/db/revisions';
import { findOrCreateSeason } from '../../src/lib/server/import/entities';
import { loadForEdit } from '../../src/lib/server/matches/form-data';
import { saveEdit, saveNewMatch } from '../../src/lib/server/matches/save';
import { uuidv7 } from '../../src/lib/uuid';
import { createTestDb, MIGRATIONS_FOLDER, rawInsert } from '../helpers/test-db';

const NOW = '2026-09-14T10:00:00.000Z';
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('match.round', () => {
	it('is a field of the match form', () => {
		expect(FIELD_NAMES).toContain('round');
	});

	it('is kept in revisions and put back by a restore', () => {
		const t = createTestDb();
		const seasonId = findOrCreateSeason(t.db, '2026-2027', NOW);
		const { id } = createMatch(t.db, { seasonId, scope: 'national', round: 'Ronde 1' });
		updateMatch(t.db, id, { round: 'Ronde 2' });
		restoreRevision(t.db, id, 1, latestRevision(t.db, id));
		expect(t.sqlite.prepare('SELECT round FROM match').get()).toEqual({ round: 'Ronde 1' });
		t.close();
	});

	it('is added to a filled database without changing its rows', () => {
		// The migrations as they were before this one.
		const before = mkdtempSync(join(tmpdir(), 'knhb-round-'));
		dirs.push(before);
		cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
		const journalFile = join(before, 'meta/_journal.json');
		const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
			entries: { tag: string }[];
		};
		journal.entries = journal.entries.filter((entry) => entry.tag < '0006');
		writeFileSync(journalFile, JSON.stringify(journal));

		const db = openDatabase(':memory:');
		migrateDatabase(db, before);
		const sqlite = db.$client;
		const seasonId = rawInsert(sqlite, 'season', { label: '2026-2027' });
		rawInsert(sqlite, 'match', { season_id: seasonId, scope: 'national', notes: 'Oud' });
		migrateDatabase(db, MIGRATIONS_FOLDER);

		expect(sqlite.prepare('SELECT notes, round FROM match').all()).toEqual([
			{ notes: 'Oud', round: null }
		]);
		sqlite.close();
	});
});

describe('match.round in old revisions and the form', () => {
	it('restores a revision written before the column existed and leaves the round alone', () => {
		const t = createTestDb();
		const seasonId = findOrCreateSeason(t.db, '2026-2027', NOW);
		const { id } = createMatch(t.db, { seasonId, scope: 'national', notes: 'Oud' });
		const first = t.sqlite.prepare('SELECT snapshot_json AS json FROM match_revision').get() as {
			json: string;
		};
		const snapshot = JSON.parse(first.json) as { match: Record<string, unknown> };
		delete snapshot.match.round;
		rawInsert(t.sqlite, 'match_revision', {
			match_id: id,
			revision_no: 2,
			snapshot_json: JSON.stringify(snapshot),
			reason: 'edit'
		});
		updateMatch(t.db, id, { notes: 'Nieuw', round: 'Finale' });

		expect(restoreRevision(t.db, id, 2, latestRevision(t.db, id))).toEqual({ changed: true });
		expect(t.sqlite.prepare('SELECT notes, round FROM match').get()).toEqual({
			notes: 'Oud',
			round: 'Finale'
		});
		t.close();
	});

	it('is saved, changed and emptied through the match form', () => {
		const t = createTestDb();
		const context = { now: NOW, userId: 'owner' };
		const parse = (values: Record<string, string>) => {
			const form = new FormData();
			for (const [key, value] of Object.entries(values)) form.set(key, value);
			const parsed = parseMatchForm(form, { dateRequired: true });
			if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
			return parsed.data;
		};
		const id = uuidv7();
		saveNewMatch(
			t.db,
			parse({
				id,
				scope: 'national',
				date: '2026-09-12',
				status: 'played',
				discipline: '',
				round: 'Ronde 1'
			}),
			context
		);
		const round = () => t.sqlite.prepare('SELECT round FROM match').get();
		expect(round()).toEqual({ round: 'Ronde 1' });
		for (const [typed, stored] of [
			['Ronde 2', 'Ronde 2'],
			['', null]
		] as const) {
			const loaded = loadForEdit(t.db, id)!.values;
			saveEdit(t.db, id, parse({ ...loaded, round: typed }), context);
			expect(round()).toEqual({ round: stored });
		}
		t.close();
	});
});
