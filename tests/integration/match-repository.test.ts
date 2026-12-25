import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	countMatches,
	getMatch,
	getMatchWithGrades,
	listGrades,
	listGradesForStatistics,
	listMatches,
	matchOverallGrade
} from '../../src/lib/server/db/match-queries';
import {
	createMatch,
	InvalidMatchError,
	MatchDeletedError,
	MatchNotFoundError,
	restoreMatch,
	setGrade,
	softDeleteGrade,
	softDeleteMatch,
	updateMatch,
	type MatchRow,
	type NewMatchInput
} from '../../src/lib/server/db/matches';
import { SNAPSHOT_VERSION, type MatchSnapshot } from '../../src/lib/server/db/revisions';
import { uuidv7 } from '../../src/lib/uuid';
import {
	CHECK,
	createTestDb,
	expectConstraint,
	FOREIGN_KEY,
	rawInsert,
	type TestDb
} from '../helpers/test-db';

const T1 = '2026-09-12T20:00:00.000Z';
const T2 = '2026-09-13T08:00:00.000Z';
const T3 = '2026-09-14T08:00:00.000Z';
const T4 = '2026-09-15T08:00:00.000Z';
const at = (iso: string) => ({ now: () => iso });

let t: TestDb;
let seasonId: string;
let base: NewMatchInput;

beforeEach(() => {
	t = createTestDb();
	seasonId = rawInsert(t.sqlite, 'season', { label: '2026-2027' });
	base = { seasonId, scope: 'national' };
});
afterEach(() => t.close());

interface RevisionRow {
	revision_no: number;
	reason: string;
	changed_by: string | null;
	created_at: string;
	snapshot: MatchSnapshot;
}

function revisions(matchId: string): RevisionRow[] {
	const rows = t.sqlite
		.prepare(
			'SELECT revision_no, reason, changed_by, created_at, snapshot_json FROM match_revision WHERE match_id = ? ORDER BY revision_no'
		)
		.all(matchId) as Array<RevisionRow & { snapshot_json: string }>;
	return rows.map(({ snapshot_json, ...row }) => ({ ...row, snapshot: JSON.parse(snapshot_json) }));
}

const countRows = (table: string) =>
	(t.sqlite.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n;

function makeMatch(extra: Partial<NewMatchInput> = {}, when = T1): MatchRow {
	return createMatch(t.db, { ...base, ...extra }, at(when));
}

describe('createMatch', () => {
	it('inserts the match and exactly one revision with the full snapshot', () => {
		const created = createMatch(
			t.db,
			{ ...base, discipline: 'outdoor', cardsGreen: 0, cardsYellow: 1, notes: 'x' },
			{ ...at(T1), changedBy: 'user-1' }
		);

		expect(created).toMatchObject({
			seasonId,
			scope: 'national',
			role: 'umpire',
			status: 'played',
			source: 'manual',
			cardsGreen: 0,
			cardsYellow: 1,
			cardsRed: null,
			createdAt: T1,
			updatedAt: T1,
			deletedAt: null
		});
		expect(created.id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
		);

		const [only, ...rest] = revisions(created.id);
		expect(rest).toEqual([]);
		expect(only).toMatchObject({
			revision_no: 1,
			reason: 'create',
			changed_by: 'user-1',
			created_at: T1
		});
		expect(only.snapshot.version).toBe(SNAPSHOT_VERSION);
		expect(only.snapshot.grades).toEqual([]);
		expect(only.snapshot.match).toMatchObject({
			id: created.id,
			season_id: seasonId,
			scope: 'national',
			cards_green: 0,
			cards_yellow: 1,
			cards_red: null,
			deleted_at: null
		});
		// snapshot keys are the SQL column names
		expect(Object.keys(only.snapshot.match)).toEqual(
			(t.sqlite.prepare('PRAGMA table_info("match")').all() as Array<{ name: string }>).map(
				(c) => c.name
			)
		);
	});

	it('works with date, kickoff, teams, venue, competition and discipline all unknown', () => {
		const created = makeMatch();
		expect(created).toMatchObject({
			matchDate: null,
			kickoffAt: null,
			homeTeamId: null,
			awayTeamId: null,
			venueId: null,
			competitionId: null,
			discipline: null
		});
		expect(overallOf(created.id)).toBeNull();
	});

	it('accepts a client id and is idempotent: a retried create adds nothing', () => {
		const id = uuidv7();
		const first = makeMatch({ id, notes: 'first' });
		const again = makeMatch({ id, notes: 'second attempt' }, T2);

		expect(first.id).toBe(id);
		expect(again).toEqual(first);
		expect(countRows('match')).toBe(1);
		expect(revisions(id)).toHaveLength(1);
		expect(getMatch(t.db, id)?.notes).toBe('first');
	});

	it('a retried create with the id of a soft deleted match returns it as it is: no resurrection, no revision', () => {
		const id = uuidv7();
		makeMatch({ id });
		const deleted = softDeleteMatch(t.db, id, at(T2));
		const again = makeMatch({ id }, T3);

		expect(again).toEqual(deleted);
		expect(again.deletedAt).toBe(T2);
		expect(countRows('match')).toBe(1);
		expect(revisions(id).map((r) => r.reason)).toEqual(['create', 'delete']);
	});

	it('normalises the kickoff to UTC and derives the Europe/Amsterdam match date', () => {
		const summer = makeMatch({ kickoffAt: '2026-09-12T11:30:00+02:00' });
		expect(summer).toMatchObject({
			kickoffAt: '2026-09-12T09:30:00.000Z',
			matchDate: '2026-09-12'
		});

		// 22:30 UTC on 12 September is 00:30 on the 13th in Amsterdam (UTC+2)
		const late = makeMatch({ kickoffAt: new Date('2026-09-12T22:30:00Z') });
		expect(late).toMatchObject({ kickoffAt: '2026-09-12T22:30:00.000Z', matchDate: '2026-09-13' });

		const winter = makeMatch({ kickoffAt: '2026-01-15T23:30:00Z' });
		expect(winter.matchDate).toBe('2026-01-16');
	});

	it('keeps a match date given without a kickoff, and checks one given with a kickoff', () => {
		expect(makeMatch({ matchDate: '2026-09-12' })).toMatchObject({
			matchDate: '2026-09-12',
			kickoffAt: null
		});
		expect(
			makeMatch({ kickoffAt: '2026-09-12T09:30:00Z', matchDate: '2026-09-12' }).matchDate
		).toBe('2026-09-12');
		expect(() => makeMatch({ kickoffAt: '2026-09-12T22:30:00Z', matchDate: '2026-09-12' })).toThrow(
			InvalidMatchError
		);
	});

	it.each([
		'not a date',
		'2026-09-12',
		'2026-09-12 10:00',
		'2026-09-12T10:00',
		'',
		'2026-13-45T10:00:00Z',
		// Date parsing would roll these over to another day instead of failing
		'2026-02-30T10:00:00Z',
		'2026-02-29T10:00:00Z',
		'2026-04-31T10:00:00+02:00',
		'2026-09-12T24:00:00Z'
	])('rejects the kickoff %j without writing anything', (kickoffAt) => {
		expect(() => makeMatch({ kickoffAt })).toThrow(InvalidMatchError);
		expect(countRows('match')).toBe(0);
		expect(countRows('match_revision')).toBe(0);
	});

	it('accepts a real leap day and the last hour of a day', () => {
		expect(makeMatch({ kickoffAt: '2028-02-29T10:00:00Z' }).kickoffAt).toBe(
			'2028-02-29T10:00:00.000Z'
		);
		expect(makeMatch({ kickoffAt: '2026-09-12T23:59:59Z' }).kickoffAt).toBe(
			'2026-09-12T23:59:59.000Z'
		);
	});

	// A match is deleted only through softDeleteMatch (which writes the 'delete' revision), never by
	// creating it with deletedAt set.
	it.each(['createdAt', 'updatedAt', 'deletedAt', 'notAColumn'])(
		'refuses to create a match with %s set, and writes nothing',
		(field) => {
			expect(() => makeMatch({ [field]: T1 } as never)).toThrow(InvalidMatchError);
			expect(countRows('match')).toBe(0);
			expect(countRows('match_revision')).toBe(0);
		}
	);

	it.each(['', 'abc', 'match-1', uuidv7().toUpperCase(), '0190f2b0-0000-4000-8000-000000000000'])(
		'rejects the client id %j (not a lowercase UUID v7), and writes nothing',
		(id) => {
			expect(() => makeMatch({ id })).toThrow(InvalidMatchError);
			expect(countRows('match')).toBe(0);
			expect(countRows('match_revision')).toBe(0);
		}
	);

	it('lets the database reject bad values, and writes nothing', () => {
		expectConstraint(() => makeMatch({ cardsGreen: -1 }), CHECK, 'match_cards_valid');
		expect(countRows('match')).toBe(0);
		expect(countRows('match_revision')).toBe(0);
	});
});

const overallOf = (matchId: string) => matchOverallGrade(t.db, matchId);

describe('updateMatch', () => {
	it('writes the change, moves updated_at, and adds one edit revision with the new snapshot', () => {
		const created = makeMatch({ cardsGreen: 0 });
		const updated = updateMatch(
			t.db,
			created.id,
			{ cardsGreen: 2, discipline: 'indoor', notes: 'wet' },
			{ ...at(T2), changedBy: 'user-1' }
		);

		expect(updated).toMatchObject({
			cardsGreen: 2,
			discipline: 'indoor',
			notes: 'wet',
			createdAt: T1,
			updatedAt: T2
		});
		expect(getMatch(t.db, created.id)).toEqual(updated);

		const list = revisions(created.id);
		expect(list.map((r) => [r.revision_no, r.reason])).toEqual([
			[1, 'create'],
			[2, 'edit']
		]);
		expect(list[1]).toMatchObject({ changed_by: 'user-1', created_at: T2 });
		expect(list[1].snapshot.match).toMatchObject({
			cards_green: 2,
			discipline: 'indoor',
			updated_at: T2
		});
		// the first revision still shows the old state
		expect(list[0].snapshot.match).toMatchObject({ cards_green: 0, discipline: null });
	});

	it('writes nothing for a no-op edit: no revision, updated_at unchanged', () => {
		const created = makeMatch({ cardsGreen: 1, notes: 'same' });
		for (const patch of [
			{},
			{ cardsGreen: 1 },
			{ notes: 'same', cardsGreen: 1 },
			{ notes: undefined },
			{ discipline: null }
		]) {
			expect(updateMatch(t.db, created.id, patch, at(T2))).toEqual(created);
		}
		expect(revisions(created.id)).toHaveLength(1);
		expect(getMatch(t.db, created.id)?.updatedAt).toBe(T1);
	});

	it('only writes the fields that really change', () => {
		const created = makeMatch({ cardsGreen: 1, notes: 'same' });
		updateMatch(t.db, created.id, { cardsGreen: 1, notes: 'new' }, at(T2));
		expect(getMatch(t.db, created.id)).toMatchObject({
			cardsGreen: 1,
			notes: 'new',
			updatedAt: T2
		});
		expect(revisions(created.id)).toHaveLength(2);
	});

	it('can set a known value back to unknown (NULL), which is not the same as 0', () => {
		const created = makeMatch({ cardsRed: 0 });
		updateMatch(t.db, created.id, { cardsRed: null }, at(T2));
		expect(getMatch(t.db, created.id)?.cardsRed).toBeNull();
	});

	it('re-derives the match date when only the kickoff is patched', () => {
		const created = makeMatch({ kickoffAt: '2026-09-12T09:30:00Z' });
		const moved = updateMatch(t.db, created.id, { kickoffAt: '2026-09-19T22:30:00Z' }, at(T2));
		expect(moved).toMatchObject({ kickoffAt: '2026-09-19T22:30:00.000Z', matchDate: '2026-09-20' });
	});

	it('treats the same instant in another notation as no change', () => {
		const created = makeMatch({ kickoffAt: '2026-09-12T09:30:00Z' });
		const same = updateMatch(t.db, created.id, { kickoffAt: '2026-09-12T11:30:00+02:00' }, at(T2));
		expect(same).toEqual(created);
		expect(revisions(created.id)).toHaveLength(1);
	});

	it('leaves the match date alone when the kickoff is cleared', () => {
		const created = makeMatch({ kickoffAt: '2026-09-12T09:30:00Z' });
		const cleared = updateMatch(t.db, created.id, { kickoffAt: null }, at(T2));
		expect(cleared).toMatchObject({ kickoffAt: null, matchDate: '2026-09-12' });
	});

	it('rejects a match date that disagrees with the kickoff, given or stored', () => {
		const created = makeMatch({ kickoffAt: '2026-09-12T09:30:00Z' });
		expect(() =>
			updateMatch(t.db, created.id, { kickoffAt: '2026-09-13T09:30:00Z', matchDate: '2026-09-12' })
		).toThrow(InvalidMatchError);
		expect(() => updateMatch(t.db, created.id, { matchDate: '2026-09-13' })).toThrow(
			InvalidMatchError
		);
		expect(getMatch(t.db, created.id)).toEqual(created);
		expect(revisions(created.id)).toHaveLength(1);
	});

	it.each(['id', 'createdAt', 'updatedAt', 'deletedAt', 'notAColumn'])(
		'refuses to edit %s and writes nothing',
		(field) => {
			const created = makeMatch();
			expect(() => updateMatch(t.db, created.id, { [field]: 'x' } as never)).toThrow(
				InvalidMatchError
			);
			expect(getMatch(t.db, created.id)).toEqual(created);
			expect(revisions(created.id)).toHaveLength(1);
		}
	);

	it('throws for an unknown match and for a deleted one', () => {
		expect(() => updateMatch(t.db, uuidv7(), { notes: 'x' })).toThrow(MatchNotFoundError);
		const created = makeMatch();
		softDeleteMatch(t.db, created.id, at(T2));
		expect(() => updateMatch(t.db, created.id, { notes: 'x' }, at(T3))).toThrow(MatchDeletedError);
		expect(revisions(created.id)).toHaveLength(2);
	});

	it('rolls back when the database rejects the change: no partial edit, no revision', () => {
		const created = makeMatch({ notes: 'keep' });
		expectConstraint(
			() => updateMatch(t.db, created.id, { notes: 'lost', cardsRed: -2 }, at(T2)),
			CHECK,
			'match_cards_valid'
		);
		expect(getMatch(t.db, created.id)).toEqual(created);
		expect(revisions(created.id)).toHaveLength(1);
	});
});

describe('softDeleteMatch and restoreMatch', () => {
	it('soft delete sets deleted_at, keeps the row and its grades, and adds a delete revision', () => {
		const created = makeMatch();
		setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		const deleted = softDeleteMatch(t.db, created.id, { ...at(T3), changedBy: 'user-1' });

		expect(deleted).toMatchObject({ deletedAt: T3, updatedAt: T3 });
		expect(countRows('match')).toBe(1);
		expect(countRows('match_grade')).toBe(1);
		expect(t.sqlite.prepare('SELECT deleted_at FROM match_grade').get()).toEqual({
			deleted_at: null
		});

		const last = revisions(created.id).at(-1)!;
		expect(last).toMatchObject({ revision_no: 3, reason: 'delete', changed_by: 'user-1' });
		expect(last.snapshot.match).toMatchObject({ deleted_at: T3 });
		expect(last.snapshot.grades).toHaveLength(1);
	});

	it('soft deleting a deleted match is a no-op', () => {
		const created = makeMatch();
		softDeleteMatch(t.db, created.id, at(T2));
		const again = softDeleteMatch(t.db, created.id, at(T3));
		expect(again.deletedAt).toBe(T2);
		expect(revisions(created.id).map((r) => r.reason)).toEqual(['create', 'delete']);
	});

	it('restore clears deleted_at and adds a restore revision; restoring a live match is a no-op', () => {
		const created = makeMatch();
		expect(restoreMatch(t.db, created.id, at(T2))).toEqual(created);
		softDeleteMatch(t.db, created.id, at(T2));
		const restored = restoreMatch(t.db, created.id, at(T3));

		expect(restored).toMatchObject({ deletedAt: null, updatedAt: T3 });
		expect(getMatch(t.db, created.id)).toEqual(restored);
		expect(revisions(created.id).map((r) => [r.revision_no, r.reason])).toEqual([
			[1, 'create'],
			[2, 'delete'],
			[3, 'restore']
		]);
	});

	it('restore brings the grades back into reads and statistics, and its snapshot holds them', () => {
		const created = makeMatch();
		setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		setGrade(t.db, created.id, { source: 'partner', score10: 6 }, at(T2));
		softDeleteGrade(t.db, created.id, 'partner', at(T2));
		softDeleteMatch(t.db, created.id, at(T3));
		expect(listGradesForStatistics(t.db)).toEqual([]);

		restoreMatch(t.db, created.id, at(T4));

		// the grade that was deleted on its own stays deleted: restoring a match restores only the match
		expect(listGrades(t.db, created.id).map((g) => [g.source, g.score10])).toEqual([['self', 8]]);
		expect(listGradesForStatistics(t.db)).toEqual([
			expect.objectContaining({ matchId: created.id, source: 'self', score10: 8 })
		]);
		expect(matchOverallGrade(t.db, created.id)).toBe(8);
		const restore = revisions(created.id).at(-1)!;
		expect(restore.reason).toBe('restore');
		expect(restore.snapshot.match).toMatchObject({ deleted_at: null });
		expect(restore.snapshot.grades.map((g) => [g.source, g.deleted_at])).toEqual([
			['partner', T2],
			['self', null]
		]);
	});

	it('throws for an unknown match', () => {
		expect(() => softDeleteMatch(t.db, uuidv7())).toThrow(MatchNotFoundError);
		expect(() => restoreMatch(t.db, uuidv7())).toThrow(MatchNotFoundError);
	});
});

describe('grades', () => {
	it('adding a grade writes an edit revision whose snapshot holds the grade', () => {
		const created = makeMatch();
		const grade = setGrade(
			t.db,
			created.id,
			{
				source: 'self',
				score10: 8,
				formVersion: 'v2_1to5',
				itemScores: [4, 4, 4, 4],
				rawTotal: 16,
				rawMax: 20
			},
			at(T2)
		);

		expect(grade).toMatchObject({
			matchId: created.id,
			source: 'self',
			score10: 8,
			formVersion: 'v2_1to5',
			itemScoresJson: '[4,4,4,4]',
			rawTotal: 16,
			rawMax: 20,
			note: null,
			createdAt: T2,
			deletedAt: null
		});
		const list = revisions(created.id);
		expect(list.map((r) => [r.revision_no, r.reason])).toEqual([
			[1, 'create'],
			[2, 'edit']
		]);
		expect(list[1].snapshot.grades).toEqual([
			expect.objectContaining({ id: grade.id, match_id: created.id, source: 'self', score_10: 8 })
		]);
		expect(list[0].snapshot.grades).toEqual([]);
	});

	it('stores item scores given as an object', () => {
		const created = makeMatch();
		const grade = setGrade(
			t.db,
			created.id,
			{ source: 'coach', score10: 8.4, itemScores: { positionering: 5, samenwerken: 4 } },
			at(T2)
		);
		expect(JSON.parse(grade.itemScoresJson!)).toEqual({ positionering: 5, samenwerken: 4 });
	});

	it('changing a grade updates the row in place and writes one revision', () => {
		const created = makeMatch();
		const first = setGrade(
			t.db,
			created.id,
			{ source: 'self', score10: 8, authorName: 'keep me' },
			at(T2)
		);
		const changed = setGrade(t.db, created.id, { source: 'self', score10: 6.5 }, at(T3));

		expect(changed).toMatchObject({
			id: first.id,
			score10: 6.5,
			authorName: 'keep me',
			updatedAt: T3
		});
		expect(countRows('match_grade')).toBe(1);
		const list = revisions(created.id);
		expect(list).toHaveLength(3);
		expect(list[2].snapshot.grades[0]).toMatchObject({ score_10: 6.5, author_name: 'keep me' });
		expect(list[1].snapshot.grades[0]).toMatchObject({ score_10: 8 });
	});

	it('setting the same grade again writes nothing', () => {
		const created = makeMatch();
		const first = setGrade(
			t.db,
			created.id,
			{ source: 'partner', score10: 7, itemScores: [3, 4, 4, 3] },
			at(T2)
		);
		const again = setGrade(
			t.db,
			created.id,
			{ source: 'partner', score10: 7, itemScores: [3, 4, 4, 3] },
			at(T3)
		);
		expect(again).toEqual(first);
		expect(revisions(created.id)).toHaveLength(2);
	});

	it('keeps one live grade per source and several sources side by side', () => {
		const created = makeMatch();
		setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		setGrade(t.db, created.id, { source: 'partner', score10: 7 }, at(T2));
		setGrade(t.db, created.id, { source: 'self', score10: 9 }, at(T3));
		expect(listGrades(t.db, created.id).map((g) => [g.source, g.score10])).toEqual([
			['partner', 7],
			['self', 9]
		]);
	});

	it('soft deleting a grade keeps the row, writes one edit revision, and a later set adds a new row', () => {
		const created = makeMatch();
		const first = setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		const removed = softDeleteGrade(t.db, created.id, 'self', at(T3));

		expect(removed).toMatchObject({ id: first.id, deletedAt: T3 });
		expect(countRows('match_grade')).toBe(1);
		expect(listGrades(t.db, created.id)).toEqual([]);
		expect(listGrades(t.db, created.id, { includeDeleted: true })).toHaveLength(1);

		const list = revisions(created.id);
		expect(list.map((r) => r.reason)).toEqual(['create', 'edit', 'edit']);
		// the snapshot keeps soft deleted grades, flagged by deleted_at
		expect(list[2].snapshot.grades).toEqual([
			expect.objectContaining({ id: first.id, deleted_at: T3 })
		]);

		const second = setGrade(t.db, created.id, { source: 'self', score10: 6 }, at(T4));
		expect(second.id).not.toBe(first.id);
		expect(countRows('match_grade')).toBe(2);
		expect(revisions(created.id).at(-1)!.snapshot.grades).toHaveLength(2);
	});

	it('soft deleting a grade that is not there is a no-op returning null', () => {
		const created = makeMatch();
		expect(softDeleteGrade(t.db, created.id, 'coach', at(T2))).toBeNull();
		expect(revisions(created.id)).toHaveLength(1);
	});

	it('refuses grade changes on a deleted or unknown match', () => {
		const created = makeMatch();
		softDeleteMatch(t.db, created.id, at(T2));
		expect(() => setGrade(t.db, created.id, { source: 'self', score10: 8 })).toThrow(
			MatchDeletedError
		);
		expect(() => softDeleteGrade(t.db, created.id, 'self')).toThrow(MatchDeletedError);
		expect(() => setGrade(t.db, uuidv7(), { source: 'self', score10: 8 })).toThrow(
			MatchNotFoundError
		);
	});

	it.each([0, 0.9, 10.1])('rolls back a rejected grade %j: no row and no revision', (score10) => {
		const created = makeMatch();
		expectConstraint(
			() => setGrade(t.db, created.id, { source: 'self', score10 }, at(T2)),
			CHECK,
			'match_grade_score_10_range'
		);
		expect(countRows('match_grade')).toBe(0);
		expect(revisions(created.id)).toHaveLength(1);
	});

	it.each([
		['raw points above the maximum', { rawTotal: 21, rawMax: 20 }, CHECK, 'match_grade_raw_valid'],
		['raw points without a maximum', { rawTotal: 16 }, CHECK, 'match_grade_raw_valid'],
		['an unknown form version', { formVersion: 'v3' }, CHECK, 'match_grade_form_version_valid'],
		['item scores that are not an array or object', { itemScores: 5 }, CHECK, 'item_scores_json'],
		['an attachment that does not exist', { attachmentId: uuidv7() }, FOREIGN_KEY, undefined]
	])('rolls back a grade with %s: no row and no revision', (_label, extra, code, detail) => {
		const created = makeMatch();
		expectConstraint(
			() =>
				setGrade(
					t.db,
					created.id,
					// untyped on purpose: input can arrive from a parsed body or an imported row
					{ source: 'self', score10: 8, ...extra } as Parameters<typeof setGrade>[2],
					at(T2)
				),
			code,
			detail
		);
		expect(countRows('match_grade')).toBe(0);
		expect(revisions(created.id)).toHaveLength(1);
	});

	it('rejects a grade source the database does not know, and leaves nothing behind', () => {
		const created = makeMatch();
		expectConstraint(
			() => setGrade(t.db, created.id, { source: 'referee', score10: 8 } as never, at(T2)),
			CHECK,
			'match_grade_source_valid'
		);
		expect(countRows('match_grade')).toBe(0);
		expect(revisions(created.id)).toHaveLength(1);
	});

	it('a rejected change to an existing grade leaves it as it was', () => {
		const created = makeMatch();
		const first = setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		expectConstraint(
			() =>
				setGrade(
					t.db,
					created.id,
					{ source: 'self', score10: 8, rawTotal: 30, rawMax: 20 },
					at(T3)
				),
			CHECK,
			'match_grade_raw_valid'
		);
		expect(listGrades(t.db, created.id)).toEqual([first]);
		expect(revisions(created.id)).toHaveLength(2);
	});
});

describe('revision numbers', () => {
	it('count up per match, gapless, and are independent between matches', () => {
		const a = makeMatch();
		const b = makeMatch();
		updateMatch(t.db, a.id, { notes: '1' }, at(T2));
		updateMatch(t.db, b.id, { notes: '1' }, at(T2));
		setGrade(t.db, a.id, { source: 'self', score10: 8 }, at(T3));
		softDeleteMatch(t.db, a.id, at(T3));
		restoreMatch(t.db, a.id, at(T4));

		expect(revisions(a.id).map((r) => r.revision_no)).toEqual([1, 2, 3, 4, 5]);
		expect(revisions(b.id).map((r) => r.revision_no)).toEqual([1, 2]);
		expect(t.sqlite.prepare('SELECT count(*) AS n FROM match_revision').get()).toEqual({ n: 7 });
	});
});

describe('atomicity: a failing revision insert rolls the change back', () => {
	function breakRevisions() {
		t.sqlite.exec(
			`CREATE TRIGGER "test_revision_fails" BEFORE INSERT ON "match_revision" BEGIN SELECT RAISE(ABORT, 'revision insert failed'); END;`
		);
	}
	const failing = (fn: () => unknown) =>
		expectConstraint(fn, 'SQLITE_CONSTRAINT_TRIGGER', 'revision insert failed');

	it('createMatch leaves no match behind', () => {
		breakRevisions();
		failing(() => makeMatch());
		expect(countRows('match')).toBe(0);
	});

	it('updateMatch leaves the match unchanged', () => {
		const created = makeMatch({ notes: 'before' });
		breakRevisions();
		failing(() => updateMatch(t.db, created.id, { notes: 'after' }, at(T2)));
		expect(getMatch(t.db, created.id)).toEqual(created);
	});

	it('softDeleteMatch and restoreMatch leave deleted_at as it was', () => {
		const created = makeMatch();
		const other = makeMatch();
		softDeleteMatch(t.db, other.id, at(T2));
		breakRevisions();
		failing(() => softDeleteMatch(t.db, created.id, at(T3)));
		failing(() => restoreMatch(t.db, other.id, at(T3)));
		expect(getMatch(t.db, created.id)).toEqual(created);
		expect(getMatch(t.db, other.id, { includeDeleted: true })?.deletedAt).toBe(T2);
	});

	it('setGrade and softDeleteGrade leave the grades as they were', () => {
		const created = makeMatch();
		const grade = setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		breakRevisions();
		failing(() => setGrade(t.db, created.id, { source: 'self', score10: 5 }, at(T3)));
		failing(() => setGrade(t.db, created.id, { source: 'partner', score10: 5 }, at(T3)));
		failing(() => softDeleteGrade(t.db, created.id, 'self', at(T3)));
		expect(listGrades(t.db, created.id, { includeDeleted: true })).toEqual([grade]);
	});
});

describe('reads exclude soft deleted rows by default', () => {
	it('list, get and count leave out a deleted match; includeDeleted brings it back', () => {
		const keep = makeMatch({ matchDate: '2026-09-12' });
		const gone = makeMatch({ matchDate: '2026-09-19' });
		softDeleteMatch(t.db, gone.id, at(T2));

		expect(countRows('match')).toBe(2);
		expect(countMatches(t.db)).toBe(1);
		expect(countMatches(t.db, { includeDeleted: true })).toBe(2);
		expect(listMatches(t.db).map((m) => m.id)).toEqual([keep.id]);
		expect(listMatches(t.db, { includeDeleted: true }).map((m) => m.id)).toEqual([
			gone.id,
			keep.id
		]);
		expect(getMatch(t.db, gone.id)).toBeNull();
		expect(getMatch(t.db, gone.id, { includeDeleted: true })).toMatchObject({
			id: gone.id,
			deletedAt: T2
		});
		expect(getMatchWithGrades(t.db, gone.id)).toBeNull();
		expect(getMatchWithGrades(t.db, gone.id, { includeDeleted: true })?.match.id).toBe(gone.id);
	});

	it('restore makes the match visible again', () => {
		const created = makeMatch();
		softDeleteMatch(t.db, created.id, at(T2));
		expect(countMatches(t.db)).toBe(0);
		restoreMatch(t.db, created.id, at(T3));
		expect(countMatches(t.db)).toBe(1);
		expect(getMatch(t.db, created.id)?.deletedAt).toBeNull();
	});

	it('filters by season and scope, newest first with undated matches last', () => {
		const other = rawInsert(t.sqlite, 'season', { label: '2025-2026' });
		const older = makeMatch({ matchDate: '2026-01-10' });
		const newer = makeMatch({ matchDate: '2026-05-01' });
		const undated = makeMatch();
		const intl = makeMatch({ scope: 'international', matchDate: '2026-03-01' });
		const elsewhere = makeMatch({ seasonId: other });

		expect(listMatches(t.db, { seasonId }).map((m) => m.id)).toEqual([
			newer.id,
			intl.id,
			older.id,
			undated.id
		]);
		expect(listMatches(t.db, { seasonId: other }).map((m) => m.id)).toEqual([elsewhere.id]);
		expect(listMatches(t.db, { scope: 'international' }).map((m) => m.id)).toEqual([intl.id]);
		expect(countMatches(t.db, { seasonId, scope: 'national' })).toBe(3);
	});

	it('grades of a deleted match and soft deleted grades never reach statistics', () => {
		const live = makeMatch();
		const gone = makeMatch();
		setGrade(t.db, live.id, { source: 'self', score10: 8 }, at(T2));
		setGrade(t.db, live.id, { source: 'partner', score10: 6 }, at(T2));
		softDeleteGrade(t.db, live.id, 'partner', at(T3));
		setGrade(t.db, gone.id, { source: 'self', score10: 4 }, at(T2));
		softDeleteMatch(t.db, gone.id, at(T3));

		expect(listGradesForStatistics(t.db)).toEqual([
			expect.objectContaining({ matchId: live.id, source: 'self', score10: 8, seasonId })
		]);
		expect(listGrades(t.db, gone.id)).toEqual([]);
		expect(listGrades(t.db, gone.id, { includeDeleted: true })).toHaveLength(1);
		expect(matchOverallGrade(t.db, gone.id)).toBeNull();
		expect(matchOverallGrade(t.db, gone.id, { includeDeleted: true })).toBe(4);
		expect(listGradesForStatistics(t.db, { scope: 'international' })).toEqual([]);
	});

	it('the statistics read filters by season and carries scope and discipline for grouping', () => {
		const other = rawInsert(t.sqlite, 'season', { label: '2025-2026' });
		const outdoor = makeMatch({ discipline: 'outdoor' });
		const indoor = makeMatch({ seasonId: other, discipline: 'indoor', scope: 'international' });
		const unknown = makeMatch({ seasonId: other });
		setGrade(t.db, outdoor.id, { source: 'self', score10: 8 }, at(T2));
		setGrade(t.db, indoor.id, { source: 'coach', score10: 7 }, at(T2));
		setGrade(t.db, unknown.id, { source: 'self', score10: 6 }, at(T2));

		expect(listGradesForStatistics(t.db, { seasonId })).toEqual([
			{
				matchId: outdoor.id,
				seasonId,
				scope: 'national',
				discipline: 'outdoor',
				source: 'self',
				score10: 8
			}
		]);
		expect(
			listGradesForStatistics(t.db, { seasonId: other }).map((g) => [g.matchId, g.discipline])
		).toEqual(
			// the read is ordered by match id; a match with an unknown discipline keeps it NULL
			[indoor, unknown].sort((a, b) => (a.id < b.id ? -1 : 1)).map((m) => [m.id, m.discipline])
		);
		expect(
			listGradesForStatistics(t.db, { seasonId: other, scope: 'international' }).map(
				(g) => g.source
			)
		).toEqual(['coach']);
		expect(listGradesForStatistics(t.db)).toHaveLength(3);
	});

	it('the overall grade of a match is the mean of its live grades, null with none', () => {
		const created = makeMatch();
		expect(matchOverallGrade(t.db, created.id)).toBeNull();

		setGrade(t.db, created.id, { source: 'self', score10: 8 }, at(T2));
		setGrade(t.db, created.id, { source: 'partner', score10: 7 }, at(T2));
		setGrade(t.db, created.id, { source: 'coach', score10: 8.4 }, at(T2));
		setGrade(t.db, created.id, { source: 'home_team', score10: 8 }, at(T2));
		expect(matchOverallGrade(t.db, created.id)).toBeCloseTo(7.85, 10);

		softDeleteGrade(t.db, created.id, 'coach', at(T3));
		expect(matchOverallGrade(t.db, created.id)).toBeCloseTo(23 / 3, 10);
		for (const source of ['self', 'partner', 'home_team'] as const) {
			softDeleteGrade(t.db, created.id, source, at(T3));
		}
		expect(matchOverallGrade(t.db, created.id)).toBeNull();
	});
});
