// Restoring an earlier version of a match, and the history that shows what each version changed.
// All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listRevisions } from '../../src/lib/server/db/match-queries';
import {
	createMatch,
	MatchDeletedError,
	restoreMatch,
	restoreRevision,
	setGrade,
	softDeleteGrade,
	softDeleteMatch,
	StaleRevisionError,
	UnknownRevisionError,
	updateMatch
} from '../../src/lib/server/db/matches';
import { latestRevision } from '../../src/lib/server/db/revisions';
import { buildHistory } from '../../src/lib/server/matches/history';
import { createTestDb, rawInsert, type TestDb } from '../helpers/test-db';

let t: TestDb;
let id: string;
let anna: string;
let bram: string;

beforeEach(() => {
	t = createTestDb();
	const season = rawInsert(t.sqlite, 'season', { label: '2026-2027' });
	anna = rawInsert(t.sqlite, 'person', { display_name: 'Anna Proef', normalized_name: 'anna' });
	bram = rawInsert(t.sqlite, 'person', { display_name: 'Bram Test', normalized_name: 'bram' });
	// Revisions 1 to 3: created, graded by self, graded by the partner.
	id = createMatch(t.db, {
		seasonId: season,
		scope: 'national',
		matchDate: '2026-09-12',
		partnerId: anna,
		cardsGreen: 1,
		source: 'excel',
		externalId: 'row-1'
	}).id;
	setGrade(t.db, id, { source: 'self', score10: 7, itemScores: [4, 3], rawTotal: 7, rawMax: 10 });
	setGrade(t.db, id, { source: 'partner', score10: 6 });
});
afterEach(() => t.close());

const rows = (table: string) =>
	t.sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all() as Array<Record<string, unknown>>;
const match = () => rows('match')[0];
const liveGrades = () =>
	t.sqlite
		.prepare(
			'SELECT source, score_10, raw_total FROM match_grade WHERE deleted_at IS NULL ORDER BY source'
		)
		.all();
const restore = (revision: number) => restoreRevision(t.db, id, revision, latestRevision(t.db, id));

/** Revisions 4 to 7: other partner and cards, self regraded, partner removed, coach added. */
function change() {
	updateMatch(t.db, id, { partnerId: bram, cardsGreen: 3, notes: 'Later', externalId: 'row-2' });
	setGrade(t.db, id, {
		source: 'self',
		score10: 9,
		itemScores: null,
		rawTotal: null,
		rawMax: null
	});
	softDeleteGrade(t.db, id, 'partner');
	setGrade(t.db, id, { source: 'coach', score10: 8 });
}

describe('restoreRevision', () => {
	it('puts fields and grades back as one new revision, keeping history and identity', () => {
		change();
		const history = rows('match_revision');
		const grades = rows('match_grade').length;

		expect(restore(3)).toEqual({ changed: true });

		expect(match()).toMatchObject({
			id,
			partner_id: anna,
			cards_green: 1,
			notes: null,
			source: 'excel',
			external_id: 'row-2',
			deleted_at: null
		});
		expect(liveGrades()).toEqual([
			{ source: 'partner', score_10: 6, raw_total: null },
			{ source: 'self', score_10: 7, raw_total: 7 }
		]);
		// The removed partner grade came back as a new row, the coach grade was soft deleted.
		expect(rows('match_grade')).toHaveLength(grades + 1);
		const after = rows('match_revision');
		expect(after).toHaveLength(history.length + 1);
		expect(after).toEqual(expect.arrayContaining(history));
		expect(listRevisions(t.db, id)[0]).toMatchObject({ revisionNo: 8, reason: 'restore' });
	});

	it('writes nothing when the match already is like that version', () => {
		const before = [rows('match'), rows('match_grade'), rows('match_revision')];
		expect(restore(3)).toEqual({ changed: false });
		expect([rows('match'), rows('match_grade'), rows('match_revision')]).toEqual(before);
	});

	it('takes the same request twice as one restore', () => {
		change();
		const seen = latestRevision(t.db, id);
		expect(restoreRevision(t.db, id, 3, seen)).toEqual({ changed: true });
		const after = [rows('match'), rows('match_grade'), rows('match_revision')];
		expect(restoreRevision(t.db, id, 3, seen)).toEqual({ changed: false });
		expect([rows('match'), rows('match_grade'), rows('match_revision')]).toEqual(after);
		// Another version from that same old page would change something: refused, nothing written.
		expect(() => restoreRevision(t.db, id, 4, seen)).toThrow(StaleRevisionError);
		expect([rows('match'), rows('match_grade'), rows('match_revision')]).toEqual(after);
	});

	it('refuses a deleted match, a stale request and an unknown version, writing nothing', () => {
		expect(() => restoreRevision(t.db, id, 1, 2)).toThrow(StaleRevisionError);
		expect(() => restore(99)).toThrow(UnknownRevisionError);
		rawInsert(t.sqlite, 'match_revision', {
			match_id: id,
			revision_no: 4,
			snapshot_json: '{"version":2,"match":{},"grades":[]}',
			reason: 'edit'
		});
		expect(() => restore(4)).toThrow(UnknownRevisionError);
		softDeleteMatch(t.db, id);
		expect(() => restore(1)).toThrow(MatchDeletedError);
		expect(latestRevision(t.db, id)).toBe(5);
		expect(liveGrades()).toHaveLength(2);
	});

	it('does not delete the match again when the chosen version is the deletion', () => {
		softDeleteMatch(t.db, id); // revision 4
		restoreMatch(t.db, id); // revision 5
		updateMatch(t.db, id, { cardsGreen: 2 }); // revision 6
		expect(restore(4)).toEqual({ changed: true });
		expect(match()).toMatchObject({ cards_green: 1, deleted_at: null });
		expect(liveGrades()).toHaveLength(2);
	});

	it('rolls everything back when the revision cannot be written', () => {
		change();
		const before = [rows('match'), rows('match_grade'), rows('match_revision')];
		t.sqlite.exec(
			"CREATE TRIGGER test_no_revision BEFORE INSERT ON match_revision BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		expect(() => restore(1)).toThrow();
		expect([rows('match'), rows('match_grade'), rows('match_revision')]).toEqual(before);
	});
});

describe('buildHistory', () => {
	it('shows each version against the one before it, with names instead of ids', () => {
		change();
		softDeleteMatch(t.db, id);
		restoreMatch(t.db, id);
		const history = buildHistory(t.db, id);
		const version = (n: number) => history.find((entry) => entry.revisionNo === n)!;

		expect(history.map((entry) => entry.revisionNo)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
		expect(version(1).reason).toBe('Aangemaakt');
		expect(version(1).changes).toContainEqual({
			label: 'Collega-scheidsrechter',
			before: '–',
			after: 'Anna Proef'
		});
		expect(version(2).changes).toEqual([
			{ label: 'Cijfer Zelf', before: '–', after: '7 (7 van 10)' }
		]);
		expect(version(4).changes).toContainEqual({
			label: 'Collega-scheidsrechter',
			before: 'Anna Proef',
			after: 'Bram Test'
		});
		expect(version(5).changes).toEqual([
			{ label: 'Cijfer Zelf', before: '7 (7 van 10)', after: '9' }
		]);
		expect(version(6).changes).toEqual([{ label: 'Cijfer Collega', before: '6', after: '–' }]);
		expect(version(8)).toMatchObject({ reason: 'Verwijderd', changes: [] });
		expect(version(9)).toMatchObject({ reason: 'Hersteld', changes: [] });
	});
});
