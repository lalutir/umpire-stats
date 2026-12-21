// Bulk edit of discipline and competition: one transaction, one revision per changed match, one
// audit row, refusals that change nothing, and the paged, filtered list the screen shows.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	BULK_PAGE_SIZE,
	BulkEditError,
	bulkSetClassification,
	filterFrom,
	listBulkMatches,
	listSeasonOptions,
	MAX_BULK_IDS,
	type BulkEditContext
} from '../../src/lib/server/db/bulk-edit';
import { createMatch, softDeleteMatch } from '../../src/lib/server/db/matches';
import { findOrCreateSeason } from '../../src/lib/server/import/entities';
import { uuidv7 } from '../../src/lib/uuid';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
const NOW = '2026-09-05T12:00:00.000Z';
const at = { now: () => NOW };
let tick = 0;
const context: BulkEditContext = {
	now: () => new Date(Date.UTC(2026, 8, 6, 10, 0, 0) + tick++ * 1000),
	userId: null
};

let season1: string;
let season2: string;

beforeEach(() => {
	t = createTestDb();
	tick = 0;
	season1 = findOrCreateSeason(t.db, '2024-2025', NOW);
	season2 = findOrCreateSeason(t.db, '2025-2026', NOW);
});
afterEach(() => t.close());

function newMatch(
	seasonId: string,
	extra: Partial<Parameters<typeof createMatch>[1]> = {}
): string {
	return createMatch(t.db, { seasonId, scope: 'national', source: 'excel', ...extra }, at).id;
}

function count(sql: string, ...params: unknown[]): number {
	return (t.sqlite.prepare(sql).get(...params) as { n: number }).n;
}

describe('setting discipline and competition', () => {
	it('changes every selected match in one go, each with one edit revision', () => {
		const a = newMatch(season1, { seqInSeason: 1 });
		const b = newMatch(season1, { seqInSeason: 2 });
		const before = count('SELECT count(*) AS n FROM match_revision');

		const result = bulkSetClassification(t.db, context, {
			ids: [a, b],
			discipline: 'outdoor',
			competition: 'Hoofdklasse'
		});

		expect(result).toEqual({ selected: 2, changed: 2 });
		const rows = t.sqlite
			.prepare(
				`SELECT m.discipline, m.class_label, c.name, c.scope, c.season_id
				   FROM match m JOIN competition c ON c.id = m.competition_id
				  WHERE m.id IN (?, ?)`
			)
			.all(a, b) as Array<Record<string, unknown>>;
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row).toMatchObject({
				discipline: 'outdoor',
				class_label: 'Hoofdklasse',
				name: 'Hoofdklasse',
				scope: 'national',
				season_id: season1
			});
		}
		expect(count('SELECT count(*) AS n FROM match_revision')).toBe(before + 2);
		expect(
			count(
				`SELECT count(*) AS n FROM match_revision WHERE match_id IN (?, ?) AND reason = 'edit'`,
				a,
				b
			)
		).toBe(2);
		// One competition for both matches (same season, same scope).
		expect(count('SELECT count(*) AS n FROM competition')).toBe(1);
	});

	it('writes exactly one match.bulk_edit audit row with the number of changed matches', () => {
		const a = newMatch(season1);
		const b = newMatch(season1);
		bulkSetClassification(
			t.db,
			{ ...context, userId: null },
			{ ids: [a, b], discipline: 'indoor' }
		);
		const rows = t.sqlite
			.prepare(`SELECT detail_json FROM audit_log WHERE action = 'match.bulk_edit'`)
			.all() as Array<{ detail_json: string }>;
		expect(rows).toHaveLength(1);
		expect(JSON.parse(rows[0].detail_json)).toEqual({ reason: 'discipline', count: 2 });
	});

	it('finds a competition without regard to case and creates one per season and scope', () => {
		const national1 = newMatch(season1);
		const national2 = newMatch(season2);
		const international = newMatch(season1, { scope: 'international' });
		bulkSetClassification(t.db, context, { ids: [national1], competition: 'Hoofdklasse' });
		bulkSetClassification(t.db, context, {
			ids: [newMatch(season1)],
			competition: ' hoofdklasse '
		});
		bulkSetClassification(t.db, context, { ids: [national2], competition: 'Hoofdklasse' });
		bulkSetClassification(t.db, context, { ids: [international], competition: 'Hoofdklasse' });

		const competitions = t.sqlite
			.prepare('SELECT name, scope, season_id FROM competition ORDER BY scope, season_id')
			.all() as Array<Record<string, unknown>>;
		// national in season 1 (reused), national in season 2, international in season 1.
		expect(competitions).toHaveLength(3);
		expect(competitions.map((c) => c.scope).sort()).toEqual([
			'international',
			'national',
			'national'
		]);
	});

	it('finds a competition by the same normalised name the importers use (accents, spacing)', () => {
		bulkSetClassification(t.db, context, {
			ids: [newMatch(season1, { scope: 'international' })],
			competition: 'Zoë Cup'
		});
		bulkSetClassification(t.db, context, {
			ids: [newMatch(season1, { scope: 'international' })],
			competition: 'zoe   CUP'
		});
		expect(
			t.sqlite.prepare("SELECT name FROM competition WHERE scope = 'international'").all()
		).toEqual([{ name: 'Zoë Cup' }]);
	});

	it('fills the class label only when it is empty', () => {
		const empty = newMatch(season1);
		const named = newMatch(season1, { classLabel: 'Eerste klasse' });
		bulkSetClassification(t.db, context, { ids: [empty, named], competition: 'Hoofdklasse' });
		const labels = t.sqlite
			.prepare('SELECT id, class_label FROM match WHERE id IN (?, ?)')
			.all(empty, named) as Array<{ id: string; class_label: string }>;
		expect(labels.find((row) => row.id === empty)?.class_label).toBe('Hoofdklasse');
		expect(labels.find((row) => row.id === named)?.class_label).toBe('Eerste klasse');
	});

	it('writes no revision and no audit row for a match that already has the values', () => {
		const a = newMatch(season1, { discipline: 'outdoor' });
		const before = count('SELECT count(*) AS n FROM match_revision');
		const result = bulkSetClassification(t.db, context, { ids: [a], discipline: 'outdoor' });
		expect(result).toEqual({ selected: 1, changed: 0 });
		expect(count('SELECT count(*) AS n FROM match_revision')).toBe(before);
		expect(count(`SELECT count(*) AS n FROM audit_log WHERE action = 'match.bulk_edit'`)).toBe(0);
	});

	it('records the user in the revision and the audit row', () => {
		// Both columns are plain text (no foreign key), like the user id in the PDF import tests.
		const user = { id: uuidv7() };
		const a = newMatch(season1);
		bulkSetClassification(
			t.db,
			{ ...context, userId: user.id },
			{ ids: [a], discipline: 'indoor' }
		);
		expect(
			count(
				`SELECT count(*) AS n FROM match_revision WHERE match_id = ? AND changed_by = ?`,
				a,
				user.id
			)
		).toBe(1);
		expect(count(`SELECT count(*) AS n FROM audit_log WHERE user_id = ?`, user.id)).toBe(1);
	});
});

describe('refusals change nothing', () => {
	function snapshot() {
		return {
			match: t.sqlite
				.prepare(
					'SELECT id, discipline, competition_id, class_label, updated_at FROM match ORDER BY id'
				)
				.all(),
			revisions: count('SELECT count(*) AS n FROM match_revision'),
			competitions: count('SELECT count(*) AS n FROM competition'),
			audit: count('SELECT count(*) AS n FROM audit_log')
		};
	}

	function refused(input: Parameters<typeof bulkSetClassification>[2], code: string): void {
		const before = snapshot();
		try {
			bulkSetClassification(t.db, context, input);
			throw new Error('expected a BulkEditError');
		} catch (error) {
			expect(error).toBeInstanceOf(BulkEditError);
			expect((error as BulkEditError).code).toBe(code);
		}
		expect(snapshot()).toEqual(before);
	}

	it('refuses an unknown id for the whole request, also the valid ones', () => {
		const a = newMatch(season1);
		refused(
			{ ids: [a, uuidv7()], discipline: 'outdoor', competition: 'Nieuwe klasse' },
			'unknown_ids'
		);
	});

	it('refuses a soft deleted match', () => {
		const a = newMatch(season1);
		const gone = newMatch(season1);
		softDeleteMatch(t.db, gone, at);
		refused({ ids: [a, gone], discipline: 'outdoor' }, 'unknown_ids');
	});

	it('refuses an empty selection', () => {
		newMatch(season1);
		refused({ ids: [], discipline: 'outdoor' }, 'no_selection');
	});

	it('refuses more than 200 ids', () => {
		const ids = Array.from({ length: MAX_BULK_IDS + 1 }, () => uuidv7());
		refused({ ids, discipline: 'outdoor' }, 'too_many');
	});

	it('refuses an id that is not a UUID v7', () => {
		refused({ ids: ['not-an-id'], discipline: 'outdoor' }, 'bad_id');
	});

	it('refuses a request that changes nothing', () => {
		const a = newMatch(season1);
		refused({ ids: [a] }, 'no_change');
	});

	it('refuses a discipline that is neither outdoor nor indoor', () => {
		const a = newMatch(season1);
		refused({ ids: [a], discipline: 'beach' as never }, 'bad_discipline');
	});

	it('refuses an empty or over-long competition name', () => {
		const a = newMatch(season1);
		refused({ ids: [a], competition: '   ' }, 'bad_competition');
		refused({ ids: [a], competition: 'x'.repeat(121) }, 'bad_competition');
	});

	it('rolls back the first matches when a later one fails (one transaction)', () => {
		const a = newMatch(season1);
		const b = newMatch(season1);
		// The second match fails inside the loop: its competition insert hits a trigger-like failure.
		t.sqlite.exec(
			`CREATE TRIGGER fail_second BEFORE UPDATE OF discipline ON match
			   WHEN NEW.id = '${b}' BEGIN SELECT RAISE(ABORT, 'boom'); END`
		);
		const before = snapshot();
		expect(() =>
			bulkSetClassification(t.db, context, { ids: [a, b], discipline: 'outdoor' })
		).toThrow();
		expect(snapshot()).toEqual(before);
	});
});

describe('the list', () => {
	it('lists live matches with their names, newest season first, and leaves out deleted ones', () => {
		const old = newMatch(season1, { seqInSeason: 1 });
		const recent = newMatch(season2, { seqInSeason: 1 });
		const gone = newMatch(season2, { seqInSeason: 2 });
		softDeleteMatch(t.db, gone, at);
		const page = listBulkMatches(t.db, {});
		expect(page.items.map((item) => item.id)).toEqual([recent, old]);
		expect(page.items[0]).toMatchObject({ seasonLabel: '2025-2026', scope: 'national', seq: 1 });
		expect(page.total).toBe(2);
	});

	it('filters by season, scope, source and an empty discipline', () => {
		const a = newMatch(season1, { discipline: 'outdoor' });
		const b = newMatch(season1);
		const c = newMatch(season1, { scope: 'international' });
		const d = newMatch(season2, { source: 'manual' });
		const ids = (filter: Parameters<typeof listBulkMatches>[1]) =>
			listBulkMatches(t.db, filter)
				.items.map((item) => item.id)
				.sort();
		expect(ids({ seasonId: season2 })).toEqual([d]);
		expect(ids({ scope: 'international' })).toEqual([c]);
		expect(ids({ source: 'manual' })).toEqual([d]);
		expect(ids({ disciplineEmpty: true })).toEqual([b, c, d].sort());
		expect(ids({ seasonId: season1, disciplineEmpty: true })).toEqual([b, c].sort());
		expect(ids({})).toEqual([a, b, c, d].sort());
	});

	it('pages by 50 and clamps a page that does not exist', () => {
		for (let seq = 1; seq <= BULK_PAGE_SIZE + 5; seq += 1) newMatch(season1, { seqInSeason: seq });
		const first = listBulkMatches(t.db, {}, 1);
		const second = listBulkMatches(t.db, {}, 2);
		expect(first.items).toHaveLength(BULK_PAGE_SIZE);
		expect(second.items).toHaveLength(5);
		expect(first.pages).toBe(2);
		expect(first.items[0].seq).toBe(1);
		expect(second.items[0].seq).toBe(BULK_PAGE_SIZE + 1);
		expect(listBulkMatches(t.db, {}, 99).page).toBe(2);
		expect(listBulkMatches(t.db, {}, -3).page).toBe(1);
		expect(listBulkMatches(t.db, {}, Number.NaN).page).toBe(1);
	});

	it('shows an empty list as one page', () => {
		expect(listBulkMatches(t.db, {})).toMatchObject({ items: [], total: 0, page: 1, pages: 1 });
	});

	it('lists the seasons, newest first', () => {
		expect(listSeasonOptions(t.db).map((s) => s.label)).toEqual(['2025-2026', '2024-2025']);
	});

	it('drops filter values that do not fit', () => {
		expect(
			filterFrom({ seasonId: 'x', scope: 'galaxy', source: 'telepathy', disciplineEmpty: 'yes' })
		).toEqual({});
		expect(
			filterFrom({ seasonId: season1, scope: 'national', source: 'excel', disciplineEmpty: '1' })
		).toEqual({ seasonId: season1, scope: 'national', source: 'excel', disciplineEmpty: true });
	});
});
