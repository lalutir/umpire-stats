// The repository writes nest as savepoints inside a transaction the caller owns: the importer
// relies on it to make one run one transaction, and one match a unit that can fail alone.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMatch, setGrade, softDeleteMatch } from '../../src/lib/server/db/matches';
import { loadSeed, type Seed } from '../fixtures/seed';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
let seed: Seed;
const options = { now: () => '2026-09-05T12:00:00.000Z' };

beforeEach(() => {
	t = createTestDb();
	seed = loadSeed(t.db);
});
afterEach(() => t.close());

function counts() {
	return {
		matches: (t.sqlite.prepare('SELECT count(*) AS n FROM match').get() as { n: number }).n,
		grades: (t.sqlite.prepare('SELECT count(*) AS n FROM match_grade').get() as { n: number }).n,
		revisions: (t.sqlite.prepare('SELECT count(*) AS n FROM match_revision').get() as { n: number })
			.n
	};
}

describe('writes inside a transaction of the caller', () => {
	it('commit together with the caller, each with its revision', () => {
		const before = counts();
		t.db.transaction((tx) => {
			const created = createMatch(
				tx,
				{ seasonId: seed.seasons.current, scope: 'national' },
				options
			);
			setGrade(tx, created.id, { source: 'self', score10: 7 }, options);
		});
		expect(counts()).toEqual({
			matches: before.matches + 1,
			grades: before.grades + 1,
			revisions: before.revisions + 2
		});
	});

	it('roll back with the caller', () => {
		const before = counts();
		expect(() =>
			t.db.transaction((tx) => {
				createMatch(tx, { seasonId: seed.seasons.current, scope: 'national' }, options);
				throw new Error('caller fails');
			})
		).toThrow('caller fails');
		expect(counts()).toEqual(before);
	});

	it('a failing write undoes only itself when the caller catches it', () => {
		const before = counts();
		t.db.transaction((tx) => {
			const kept = createMatch(tx, { seasonId: seed.seasons.current, scope: 'national' }, options);
			expect(() =>
				// a grade of 11 violates the CHECK constraint: the savepoint of this write rolls back
				setGrade(tx, kept.id, { source: 'self', score10: 11 }, options)
			).toThrow();
			setGrade(tx, kept.id, { source: 'partner', score10: 8 }, options);
		});
		const after = counts();
		expect(after.matches).toBe(before.matches + 1);
		expect(after.grades).toBe(before.grades + 1); // only the partner grade
		expect(after.revisions).toBe(before.revisions + 2); // create and the partner grade
		expect(
			t.sqlite.prepare('SELECT count(*) AS n FROM match_grade WHERE score_10 = 11').get()
		).toEqual({ n: 0 });
	});

	it('every revision still carries the full snapshot after nested writes', () => {
		t.db.transaction((tx) => {
			softDeleteMatch(tx, seed.matches.noGrades, options);
		});
		const revision = t.sqlite
			.prepare(
				'SELECT reason, snapshot_json FROM match_revision WHERE match_id = ? ORDER BY revision_no DESC LIMIT 1'
			)
			.get(seed.matches.noGrades) as { reason: string; snapshot_json: string };
		expect(revision.reason).toBe('delete');
		expect(JSON.parse(revision.snapshot_json).match.deleted_at).toBe('2026-09-05T12:00:00.000Z');
	});
});
