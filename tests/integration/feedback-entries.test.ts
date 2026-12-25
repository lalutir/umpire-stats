// The repository of typed feedback on a real database: one revision per change, soft delete,
// append-only history and the CHECKs. Every name is fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createFeedbackEntry,
	getFeedbackEntry,
	listFeedbackEntries,
	listFeedbackRevisions,
	openDevelopmentPoints,
	restoreFeedbackEntry,
	setPointStatus,
	softDeleteFeedbackEntry,
	updateFeedbackEntry,
	type FeedbackEntryInput
} from '../../src/lib/server/db/feedback-entries';
import { createMatch, softDeleteMatch } from '../../src/lib/server/db/matches';
import { uuidv7 } from '../../src/lib/uuid';
import {
	CHECK,
	createTestDb,
	expectConstraint,
	rawInsert,
	TRIGGER,
	type TestDb
} from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
});
afterEach(() => t.close());

const input = (extra: Partial<FeedbackEntryInput> = {}): FeedbackEntryInput => ({
	entryDate: '2026-09-12',
	fromKind: 'coach',
	fromName: 'Test Coach',
	type: 'tip',
	item: 'positionering',
	matchId: null,
	text: 'Sta dichter bij de cirkel.',
	...extra
});

const create = (extra: Partial<FeedbackEntryInput> = {}) =>
	createFeedbackEntry(t.db, uuidv7(), input(extra));

const reasons = (id: string) => listFeedbackRevisions(t.db, id).map((row) => row.reason);

function newMatch() {
	const seasonId = rawInsert(t.sqlite, 'season', { label: '2026-2027' });
	return createMatch(t.db, { seasonId, scope: 'national', source: 'manual' }).id;
}

describe('writes', () => {
	it('records a revision for create, edit, status, delete and undelete', () => {
		const { id } = create();
		expect(updateFeedbackEntry(t.db, id, input({ text: 'Anders' }), 1)).toEqual({ changed: true });
		setPointStatus(t.db, id, 'open');
		softDeleteFeedbackEntry(t.db, id);
		restoreFeedbackEntry(t.db, id);
		expect(reasons(id)).toEqual(['create', 'edit', 'edit', 'delete', 'restore']);
		const last = JSON.parse(listFeedbackRevisions(t.db, id).at(-1)!.snapshotJson);
		expect(last).toMatchObject({
			version: 1,
			entry: { id, text: 'Anders', point_status: 'open', deleted_at: null }
		});
	});

	it('writes nothing for a repeated id or a change that changes nothing', () => {
		const { id } = create();
		createFeedbackEntry(t.db, id, input({ text: 'Tweede keer' }));
		expect(updateFeedbackEntry(t.db, id, input(), 0)).toEqual({ changed: false });
		setPointStatus(t.db, id, null);
		restoreFeedbackEntry(t.db, id);
		expect(reasons(id)).toEqual(['create']);
		expect(getFeedbackEntry(t.db, id)!.text).toBe(input().text);
	});

	it('refuses a stale edit and an edit of a deleted entry', () => {
		const { id } = create();
		updateFeedbackEntry(t.db, id, input({ text: 'Een' }), 1);
		expect(() => updateFeedbackEntry(t.db, id, input({ text: 'Twee' }), 1)).toThrow('stale');
		softDeleteFeedbackEntry(t.db, id);
		expect(() => updateFeedbackEntry(t.db, id, input({ text: 'Twee' }), 3)).toThrow('deleted');
		expect(() => setPointStatus(t.db, id, 'open')).toThrow('deleted');
		expect(reasons(id)).toEqual(['create', 'edit', 'delete']);
	});

	it('only makes a tip a development point, and keeps it a tip while it is one', () => {
		const top = create({ type: 'top' });
		expect(() => setPointStatus(t.db, top.id, 'open')).toThrow('type_has_point');
		const tip = create();
		setPointStatus(t.db, tip.id, 'done');
		expect(() => updateFeedbackEntry(t.db, tip.id, input({ type: 'remark' }), 2)).toThrow(
			'type_has_point'
		);
	});

	it('refuses an unknown or deleted match, but keeps a link to a match deleted since', () => {
		expect(() => create({ matchId: uuidv7() })).toThrow('match_unknown');
		const matchId = newMatch();
		const { id } = create({ matchId });
		softDeleteMatch(t.db, matchId);
		expect(() => create({ matchId })).toThrow('match_deleted');
		updateFeedbackEntry(t.db, id, input({ matchId, text: 'Nieuw' }), 1);
		expect(getFeedbackEntry(t.db, id)!.match).toMatchObject({ id: matchId, deleted: true });
	});

	it('rolls the change back when the revision cannot be written', () => {
		const { id } = create();
		t.sqlite.exec(
			"CREATE TRIGGER fail_revision BEFORE INSERT ON feedback_entry_revision BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		expect(() => updateFeedbackEntry(t.db, id, input({ text: 'Weg' }), 1)).toThrow();
		expect(() => softDeleteFeedbackEntry(t.db, id)).toThrow();
		expect(() => create()).toThrow();
		expect(listFeedbackEntries(t.db).map((row) => row.text)).toEqual([input().text]);
	});
});

describe('reads', () => {
	it('leaves deleted entries out, and lists only them on request', () => {
		const kept = create();
		const gone = create({ text: 'Weg' });
		softDeleteFeedbackEntry(t.db, gone.id);
		expect(listFeedbackEntries(t.db).map((row) => row.id)).toEqual([kept.id]);
		expect(listFeedbackEntries(t.db, { deleted: true }).map((row) => row.id)).toEqual([gone.id]);
		expect(getFeedbackEntry(t.db, gone.id)).toBeNull();
		expect(getFeedbackEntry(t.db, gone.id, { includeDeleted: true })!.text).toBe('Weg');
	});

	it('lists open and working-on-it points of every period, not done or deleted ones', () => {
		const ids = ['2019-01-01', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'].map(
			(entryDate) => create({ entryDate }).id
		);
		setPointStatus(t.db, ids[0], 'open');
		setPointStatus(t.db, ids[1], 'in_progress');
		setPointStatus(t.db, ids[2], 'done');
		setPointStatus(t.db, ids[3], 'open');
		softDeleteFeedbackEntry(t.db, ids[3]);
		expect(openDevelopmentPoints(t.db).map((row) => row.id)).toEqual([ids[0], ids[1]]);
	});
});

describe('constraints', () => {
	const row = {
		entry_date: '2026-09-12',
		from_kind: 'self',
		type: 'remark',
		text: 'x'
	};
	it.each([
		[{ entry_date: '2026-02-30' }, 'feedback_entry_date_valid'],
		[{ from_kind: 'fan' }, 'feedback_entry_from_valid'],
		[{ type: 'praise' }, 'feedback_entry_type_valid'],
		[{ item: 'algeheel_beeld' }, 'feedback_entry_item_valid'],
		[{ text: ' \n ' }, 'feedback_entry_text_not_blank'],
		[{ point_status: 'open' }, 'feedback_entry_status_only_tip']
	])('rejects %o', (bad, name) => {
		expectConstraint(() => rawInsert(t.sqlite, 'feedback_entry', { ...row, ...bad }), CHECK, name);
	});

	it('keeps the history append-only', () => {
		const { id } = create();
		const [revision] = listFeedbackRevisions(t.db, id);
		const table = 'feedback_entry_revision';
		expectConstraint(() => t.sqlite.exec(`UPDATE ${table} SET reason = 'edit'`), TRIGGER);
		expectConstraint(() => t.sqlite.exec(`DELETE FROM ${table}`), TRIGGER);
		expectConstraint(
			() =>
				rawInsert(
					t.sqlite,
					table,
					{ entry_id: id, revision_no: revision.revisionNo, snapshot_json: '{}', reason: 'edit' },
					'INSERT OR REPLACE'
				),
			TRIGGER
		);
		expect(listFeedbackRevisions(t.db, id)).toEqual([revision]);
	});
});
