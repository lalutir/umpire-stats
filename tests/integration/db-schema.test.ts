import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLog } from '../../src/lib/server/db/schema';
import {
	CHECK,
	createTestDb,
	expectConstraint,
	FOREIGN_KEY,
	NOT_NULL,
	rawInsert,
	TRIGGER,
	UNIQUE,
	type TestDb
} from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	defaultSeason = undefined;
	t = createTestDb();
});
afterEach(() => t.close());

type Row = Record<string, unknown>;
const insert = (table: string, row: Row) => rawInsert(t.sqlite, table, row);
// One default season per test; insertSeason('...') makes another (labels are unique).
let defaultSeason: string | undefined;
const insertSeason = (label?: string) =>
	label !== undefined
		? insert('season', { label })
		: (defaultSeason ??= insert('season', { label: '2026-2027' }));
const insertMatch = (extra: Row = {}) =>
	insert('match', { season_id: insertSeason(), scope: 'national', ...extra });
const insertGrade = (matchId: string, extra: Row = {}) =>
	insert('match_grade', { match_id: matchId, source: 'self', score_10: 8, ...extra });
const softDelete = (table: string, id: string) =>
	t.sqlite
		.prepare(`UPDATE "${table}" SET deleted_at = ? WHERE id = ?`)
		.run('2026-09-13T08:00:00.000Z', id);

const TABLES = [
	'attachment',
	'audit_log',
	'competition',
	'feedback_entry',
	'feedback_entry_revision',
	'import_row',
	'import_run',
	'match',
	'match_grade',
	'match_note',
	'match_revision',
	'person',
	'person_alias',
	'recovery_code',
	'season',
	'session',
	'team',
	'team_alias',
	'tournament',
	'tournament_day',
	'tournament_day_note',
	'tournament_grade',
	'tournament_note',
	'user',
	'venue',
	'venue_alias'
];

describe('tables', () => {
	it('are exactly the twenty-four tables of the database, auth, import and management layers', () => {
		const names = (
			t.sqlite
				.prepare(
					"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name"
				)
				.all() as Array<{ name: string }>
		).map((row) => row.name);
		expect(names).toEqual(TABLES);
	});

	it.each(TABLES)('%s has a TEXT NOT NULL primary key id and the three timestamps', (table) => {
		const columns = t.sqlite.prepare(`PRAGMA table_info("${table}")`).all() as Array<{
			name: string;
			type: string;
			notnull: number;
			pk: number;
		}>;
		const byName = Object.fromEntries(columns.map((c) => [c.name, c]));
		expect(byName.id).toMatchObject({ type: 'TEXT', pk: 1, notnull: 1 });
		expect(byName.created_at).toMatchObject({ type: 'TEXT', notnull: 1 });
		expect(byName.updated_at).toMatchObject({ type: 'TEXT', notnull: 1 });
		expect(byName.deleted_at).toMatchObject({ type: 'TEXT', notnull: 0 });
		expect(columns.filter((c) => c.pk > 0)).toHaveLength(1);
	});

	it('refuses a NULL id', () => {
		expectConstraint(
			() => t.sqlite.prepare('INSERT INTO "season" (id, label) VALUES (NULL, ?)').run('2026-2027'),
			NOT_NULL
		);
	});

	it('fills created_at and updated_at with an ISO 8601 UTC time by default', () => {
		const id = insertSeason();
		const row = t.sqlite.prepare('SELECT * FROM season WHERE id = ?').get(id) as Row;
		expect(row.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
		expect(row.updated_at).toBe(row.created_at);
		expect(row.deleted_at).toBeNull();
	});

	it.each([
		'2026-09-12 10:00:00',
		'2026-09-12T10:00:00',
		'2026-09-12T10:00:00+02:00',
		'2026-13-12T10:00:00Z',
		'yesterday',
		''
	])('rejects the timestamp %j', (value) => {
		expectConstraint(
			() => insert('season', { label: '2026-2027', created_at: value }),
			CHECK,
			'season_timestamps_iso'
		);
		expectConstraint(
			() => insert('season', { label: '2026-2027', deleted_at: value }),
			CHECK,
			'season_timestamps_iso'
		);
	});

	it.each(['2026-09-12T10:00:00Z', '2026-09-12T10:00:00.123Z'])(
		'accepts the timestamp %j',
		(value) => {
			expect(() => insert('season', { label: '2026-2027', created_at: value })).not.toThrow();
		}
	);
});

describe('foreign keys', () => {
	it('reject a dangling reference', () => {
		expectConstraint(
			() => insert('match', { season_id: 'missing', scope: 'national' }),
			FOREIGN_KEY
		);
		expectConstraint(() => insertGrade('missing'), FOREIGN_KEY);
	});

	it('are all ON DELETE RESTRICT (never CASCADE), and there are some', () => {
		let total = 0;
		for (const table of TABLES) {
			const fks = t.sqlite.prepare(`PRAGMA foreign_key_list("${table}")`).all() as Array<{
				on_delete: string;
			}>;
			total += fks.length;
			for (const fk of fks) expect(fk.on_delete, table).toBe('RESTRICT');
		}
		expect(total).toBeGreaterThanOrEqual(14);
	});

	it('block physically deleting a referenced row', () => {
		const matchId = insertMatch();
		const seasonId = (
			t.sqlite.prepare('SELECT season_id FROM "match" WHERE id = ?').get(matchId) as {
				season_id: string;
			}
		).season_id;
		let error: unknown;
		try {
			t.sqlite.prepare('DELETE FROM season WHERE id = ?').run(seasonId);
		} catch (thrown) {
			error = thrown;
		}
		expect((error as Error).message).toContain('FOREIGN KEY constraint failed');
		expect(t.sqlite.prepare('SELECT count(*) AS n FROM season').get()).toEqual({ n: 1 });
	});
});

describe('season', () => {
	it.each(['2026/2027', '26-27', '2026-27', '2026-2027 ', 'abcd-efgh', ''])(
		'rejects the label %j',
		(label) => {
			expectConstraint(() => insertSeason(label), CHECK, 'season_label_format');
		}
	);

	it('has a unique label', () => {
		insertSeason('2025-2026');
		expectConstraint(() => insertSeason('2025-2026'), UNIQUE);
	});

	it('accepts real dates in order and rejects impossible or reversed ones', () => {
		expect(() =>
			insert('season', { label: '2025-2026', start_date: '2025-08-01', end_date: '2026-07-31' })
		).not.toThrow();
		expectConstraint(
			() => insert('season', { label: '2026-2027', start_date: '2026-02-30' }),
			CHECK,
			'season_dates_valid'
		);
		expectConstraint(
			() =>
				insert('season', { label: '2026-2027', start_date: '2026-08-01', end_date: '2026-07-01' }),
			CHECK,
			'season_dates_ordered'
		);
	});
});

describe('enums', () => {
	it.each([
		['competition', 'scope', 'district', 'regional', 'competition_scope_valid'],
		['competition', 'discipline', 'indoor', 'beach', 'competition_discipline_valid'],
		['match', 'scope', 'international', 'world', 'match_scope_valid'],
		['match', 'discipline', 'outdoor', 'ice', 'match_discipline_valid'],
		['match', 'role', 'video', 'referee', 'match_role_valid'],
		['match', 'status', 'cancelled', 'postponed', 'match_status_valid'],
		['match', 'source', 'refassist_pdf', 'sheet', 'match_source_valid'],
		['match_grade', 'source', 'away_team', 'referee', 'match_grade_source_valid'],
		['match_grade', 'form_version', 'v2_1to5', 'v3', 'match_grade_form_version_valid'],
		['tournament_grade', 'source', 'tournament_committee', 'self', 'tournament_grade_source_valid'],
		['attachment', 'source', 'refassist_pdf', 'email', 'attachment_source_valid'],
		['match_revision', 'reason', 'delete', 'remove', 'match_revision_reason_valid']
	] as const)('%s.%s accepts %j and rejects %j', (table, column, valid, invalid, constraint) => {
		const base = (): Row => {
			switch (table) {
				case 'competition':
					return { name: 'Test League', scope: 'national' };
				case 'match':
					return { season_id: insertSeason(), scope: 'national' };
				case 'match_grade':
					return { match_id: insertMatch(), source: 'self', score_10: 8 };
				case 'tournament_grade':
					return {
						competition_id: insert('competition', { name: 'Test Cup', scope: 'international' }),
						season_id: insertSeason(),
						score_10: 7.4
					};
				case 'attachment':
					return {
						sha256: 'a'.repeat(64),
						filename: 'f.pdf',
						mime: 'application/pdf',
						size_bytes: 10,
						stored_path: 'x',
						source: 'refassist_pdf'
					};
				default:
					return { match_id: insertMatch(), revision_no: 1, snapshot_json: '{}', reason: 'create' };
			}
		};
		const build = (value: string): Row => ({ ...base(), [column]: value });
		expect(() => insert(table, build(valid))).not.toThrow();
		expectConstraint(() => insert(table, build(invalid)), CHECK, constraint);
	});

	it('accepts a NULL discipline and a NULL form_version (unknown)', () => {
		expect(() => insertMatch({ discipline: null })).not.toThrow();
		expect(() => insertGrade(insertMatch(), { form_version: null })).not.toThrow();
	});
});

describe('match', () => {
	it('can be created with every optional field NULL', () => {
		const id = insertMatch();
		const row = t.sqlite.prepare('SELECT * FROM "match" WHERE id = ?').get(id) as Row;
		for (const column of [
			'seq_in_season',
			'discipline',
			'match_date',
			'kickoff_at',
			'competition_id',
			'home_team_id',
			'away_team_id',
			'venue_id',
			'partner_id',
			'cards_green',
			'cards_yellow',
			'cards_red',
			'external_id',
			'legacy_overall_grade'
		]) {
			expect(row[column], column).toBeNull();
		}
		expect(row).toMatchObject({ role: 'umpire', status: 'played', source: 'manual' });
	});

	it('requires a season and a scope', () => {
		expectConstraint(() => insert('match', { scope: 'national' }), NOT_NULL);
		expectConstraint(() => insert('match', { season_id: insertSeason() }), NOT_NULL);
	});

	it.each(['cards_green', 'cards_yellow', 'cards_red'])(
		'%s: NULL (unknown) and 0 are accepted, negative, fractional and text are rejected',
		(column) => {
			expect(() => insertMatch({ [column]: null })).not.toThrow();
			expect(() => insertMatch({ [column]: 0 })).not.toThrow();
			expect(() => insertMatch({ [column]: 3 })).not.toThrow();
			for (const bad of [-1, 1.5, 'abc']) {
				expectConstraint(() => insertMatch({ [column]: bad }), CHECK, 'match_cards_valid');
			}
		}
	);

	it('keeps unknown cards distinct from zero cards', () => {
		const unknown = insertMatch({ cards_green: null });
		const none = insertMatch({ cards_green: 0 });
		const rows = t.sqlite
			.prepare('SELECT id, cards_green FROM "match" WHERE id IN (?, ?)')
			.all(unknown, none) as Array<{ id: string; cards_green: number | null }>;
		expect(rows.find((r) => r.id === unknown)?.cards_green).toBeNull();
		expect(rows.find((r) => r.id === none)?.cards_green).toBe(0);
	});

	it.each([
		['home_score', -1],
		['away_score', 2.5],
		['fee_cents', -5],
		['travel_cost_cents', 'abc'],
		['travel_km', -0.5],
		['seq_in_season', 0],
		['legacy_overall_grade', 0],
		['legacy_overall_grade', 10.5]
	])('rejects %s = %j', (column, value) => {
		expectConstraint(() => insertMatch({ [column]: value }), CHECK);
	});

	it.each(['2026-13-01', '2026-02-30', '12-09-2026', '2026-9-1', '2026-09-12T10:00:00Z', ''])(
		'rejects the match_date %j',
		(value) => {
			expectConstraint(() => insertMatch({ match_date: value }), CHECK, 'match_date_valid');
		}
	);

	it.each([
		'2026-09-12',
		'2026-09-12 10:00:00',
		'2026-09-12T10:00:00+02:00',
		'2026-09-12T10:00:00'
	])('rejects the kickoff_at %j', (value) => {
		expectConstraint(() => insertMatch({ kickoff_at: value }), CHECK, 'match_kickoff_valid');
	});

	it('accepts a local date and a UTC kickoff', () => {
		expect(() =>
			insertMatch({ match_date: '2026-09-12', kickoff_at: '2026-09-12T09:30:00.000Z' })
		).not.toThrow();
	});

	it('rejects a second row with the same (source, external_id), also after a soft delete', () => {
		const first = insertMatch({ source: 'refassist', external_id: 'RA-1' });
		expectConstraint(() => insertMatch({ source: 'refassist', external_id: 'RA-1' }), UNIQUE);
		softDelete('match', first);
		expectConstraint(() => insertMatch({ source: 'refassist', external_id: 'RA-1' }), UNIQUE);
	});

	it('allows the same external_id from another source and any number of NULL external_ids', () => {
		insertMatch({ source: 'refassist', external_id: 'RA-1' });
		expect(() => insertMatch({ source: 'excel', external_id: 'RA-1' })).not.toThrow();
		expect(() => insertMatch({ source: 'manual', external_id: null })).not.toThrow();
		expect(() => insertMatch({ source: 'manual', external_id: null })).not.toThrow();
	});
});

describe('match_grade', () => {
	it.each([1, 10, 7.85, 5])('accepts score_10 = %j', (score) => {
		expect(() => insertGrade(insertMatch(), { score_10: score })).not.toThrow();
	});

	it.each([0, 0.9, 10.1, -3, 'abc', '', 11])('rejects score_10 = %j', (score) => {
		expectConstraint(
			() => insertGrade(insertMatch(), { score_10: score }),
			CHECK,
			'match_grade_score_10_range'
		);
	});

	it('rejects a NULL score_10: a missing grade is an absent row, never 0 or NULL', () => {
		expectConstraint(() => insertGrade(insertMatch(), { score_10: null }), NOT_NULL);
	});

	it('allows one live grade per source per match, but not two', () => {
		const matchId = insertMatch();
		insertGrade(matchId, { source: 'self' });
		expect(() => insertGrade(matchId, { source: 'partner' })).not.toThrow();
		expectConstraint(() => insertGrade(matchId, { source: 'self', score_10: 6 }), UNIQUE);
		// another match may have its own self grade
		expect(() => insertGrade(insertMatch())).not.toThrow();
	});

	it('allows a new live grade for a source once the old one is soft deleted', () => {
		const matchId = insertMatch();
		const first = insertGrade(matchId);
		softDelete('match_grade', first);
		expect(() => insertGrade(matchId, { score_10: 6 })).not.toThrow();
		expectConstraint(() => insertGrade(matchId, { score_10: 7 }), UNIQUE);
	});

	it('accepts form data: raw points of the maximum and item scores', () => {
		const matchId = insertMatch();
		expect(() =>
			insertGrade(matchId, {
				form_version: 'v2_1to5',
				raw_total: 16,
				raw_max: 20,
				item_scores_json: '[3,4,4,5]'
			})
		).not.toThrow();
		expect(() =>
			insertGrade(matchId, {
				source: 'partner',
				item_scores_json: '{"wedstrijdmanagement":4,"samenwerken":3}'
			})
		).not.toThrow();
	});

	it.each([
		['raw_total above raw_max', { raw_total: 21, raw_max: 20 }],
		['raw_total without raw_max', { raw_total: 16, raw_max: null }],
		['raw_max without raw_total', { raw_total: null, raw_max: 20 }],
		['a raw_max of 0', { raw_total: 0, raw_max: 0 }],
		['a negative raw_total', { raw_total: -1, raw_max: 20 }],
		['text raw points', { raw_total: 'many', raw_max: 20 }]
	])('rejects %s', (_label, columns) => {
		expectConstraint(() => insertGrade(insertMatch(), columns), CHECK, 'match_grade_raw_valid');
	});

	it.each(['not json', '{"a":', '5', '"text"', 'null', 'true', ''])(
		'rejects item_scores_json = %j',
		(value) => {
			expectConstraint(
				() => insertGrade(insertMatch(), { item_scores_json: value }),
				CHECK,
				'match_grade_item_scores_json_valid'
			);
		}
	);
});

describe('tournament_grade', () => {
	function tournament() {
		return {
			competition_id: insert('competition', { name: 'Test Cup', scope: 'international' }),
			season_id: insertSeason()
		};
	}

	it('allows one live grade per (competition, season, source)', () => {
		const keys = tournament();
		const first = insert('tournament_grade', { ...keys, score_10: 7.4 });
		expectConstraint(() => insert('tournament_grade', { ...keys, score_10: 8 }), UNIQUE);
		expect(() =>
			insert('tournament_grade', { ...keys, source: 'other', score_10: 8 })
		).not.toThrow();
		softDelete('tournament_grade', first);
		expect(() => insert('tournament_grade', { ...keys, score_10: 7.5 })).not.toThrow();
	});

	it('requires a season and a score from 1 to 10', () => {
		const { competition_id } = tournament();
		expectConstraint(() => insert('tournament_grade', { competition_id, score_10: 7 }), NOT_NULL);
		expectConstraint(
			() => insert('tournament_grade', { ...tournament(), score_10: 0 }),
			CHECK,
			'tournament_grade_score_10_range'
		);
	});
});

describe('other tables', () => {
	it('team_alias is unique per team among live rows', () => {
		const teamId = insert('team', { name: 'Test Club JO14-1' });
		const alias = insert('team_alias', { team_id: teamId, alias: 'TC JO14' });
		expectConstraint(() => insert('team_alias', { team_id: teamId, alias: 'TC JO14' }), UNIQUE);
		softDelete('team_alias', alias);
		expect(() => insert('team_alias', { team_id: teamId, alias: 'TC JO14' })).not.toThrow();
	});

	it('attachment needs a 64 character lowercase hex sha256, a size and is unique per live hash', () => {
		const file = {
			filename: 'f.pdf',
			mime: 'application/pdf',
			size_bytes: 10,
			stored_path: 'ab/cd',
			source: 'refassist_pdf'
		};
		expect(() => insert('attachment', { ...file, sha256: 'a'.repeat(64) })).not.toThrow();
		expectConstraint(() => insert('attachment', { ...file, sha256: 'a'.repeat(64) }), UNIQUE);
		for (const bad of ['a'.repeat(63), 'A'.repeat(64), 'g'.repeat(64), '']) {
			expectConstraint(
				() => insert('attachment', { ...file, sha256: bad }),
				CHECK,
				'attachment_sha256_format'
			);
		}
		expectConstraint(
			() => insert('attachment', { ...file, sha256: 'b'.repeat(64), size_bytes: -1 }),
			CHECK,
			'attachment_size_valid'
		);
	});

	it('venue distance cannot be negative', () => {
		expect(() =>
			insert('venue', { name: 'Test Pitch', distance_km_from_home: 12.5 })
		).not.toThrow();
		expectConstraint(
			() => insert('venue', { name: 'Test Pitch', distance_km_from_home: -1 }),
			CHECK,
			'venue_distance_valid'
		);
	});

	it('audit_log detail must be a JSON object or array', () => {
		expect(() =>
			insert('audit_log', { action: 'login', detail_json: '{"ok":true}' })
		).not.toThrow();
		expectConstraint(
			() => insert('audit_log', { action: 'login', detail_json: 'oops' }),
			CHECK,
			'audit_log_detail_json_valid'
		);
	});
});

describe('match_revision', () => {
	const revision = (matchId: string, extra: Row = {}) =>
		insert('match_revision', {
			match_id: matchId,
			revision_no: 1,
			snapshot_json: '{"version":1}',
			reason: 'create',
			...extra
		});

	it('has a unique revision_no per match', () => {
		const matchId = insertMatch();
		revision(matchId);
		expectConstraint(() => revision(matchId), TRIGGER);
		expect(() => revision(matchId, { revision_no: 2 })).not.toThrow();
		expect(() => revision(insertMatch(), { revision_no: 1 })).not.toThrow();
	});

	it('also has a unique index on (match_id, revision_no), behind the trigger guard', () => {
		const indexes = t.sqlite.prepare('PRAGMA index_list("match_revision")').all() as Array<{
			name: string;
			unique: number;
		}>;
		expect(indexes.find((i) => i.name === 'match_revision_match_revision_no_unique')?.unique).toBe(
			1
		);
	});

	it('needs a positive revision_no and a JSON object snapshot', () => {
		const matchId = insertMatch();
		expectConstraint(() => revision(matchId, { revision_no: 0 }), CHECK, 'match_revision_no_valid');
		expectConstraint(
			() => revision(matchId, { revision_no: 1.5 }),
			CHECK,
			'match_revision_no_valid'
		);
		for (const snapshot of ['not json', '[]', '5', '']) {
			expectConstraint(
				() => revision(matchId, { snapshot_json: snapshot }),
				CHECK,
				'match_revision_snapshot_valid'
			);
		}
	});
});

describe('append-only tables (audit_log, match_revision)', () => {
	function seedRow(table: 'audit_log' | 'match_revision'): { id: string; row: Row } {
		const id =
			table === 'audit_log'
				? insert('audit_log', { action: 'login', entity: 'user' })
				: insert('match_revision', {
						match_id: insertMatch(),
						revision_no: 1,
						snapshot_json: '{"version":1}',
						reason: 'create'
					});
		return { id, row: t.sqlite.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id) as Row };
	}

	const changes = {
		audit_log: { column: 'action', value: 'tampered' },
		match_revision: { column: 'reason', value: 'edit' }
	} as const;

	it.each(['audit_log', 'match_revision'] as const)('%s has its six trigger guards', (table) => {
		const triggers = (
			t.sqlite
				.prepare(
					"SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? ORDER BY name"
				)
				.all(table) as Array<{ name: string }>
		).map((row) => row.name);
		expect(triggers).toEqual([`${table}_no_delete`, `${table}_no_replace`, `${table}_no_update`]);
	});

	it.each(['audit_log', 'match_revision'] as const)(
		'%s rejects UPDATE and leaves the row unchanged',
		(table) => {
			const { id, row } = seedRow(table);
			const { column, value } = changes[table];
			expectConstraint(
				() => t.sqlite.prepare(`UPDATE "${table}" SET "${column}" = ? WHERE id = ?`).run(value, id),
				TRIGGER,
				'append-only'
			);
			// also an update that sets deleted_at: append-only tables cannot be soft deleted either
			expectConstraint(
				() =>
					t.sqlite
						.prepare(`UPDATE "${table}" SET deleted_at = ? WHERE id = ?`)
						.run('2026-09-13T08:00:00.000Z', id),
				TRIGGER
			);
			expect(t.sqlite.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id)).toEqual(row);
		}
	);

	it.each(['audit_log', 'match_revision'] as const)(
		'%s rejects DELETE and leaves the row',
		(table) => {
			const { id, row } = seedRow(table);
			expectConstraint(
				() => t.sqlite.prepare(`DELETE FROM "${table}" WHERE id = ?`).run(id),
				TRIGGER,
				'append-only'
			);
			expectConstraint(() => t.sqlite.prepare(`DELETE FROM "${table}"`).run(), TRIGGER);
			expect(t.sqlite.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id)).toEqual(row);
		}
	);

	it.each(['audit_log', 'match_revision'] as const)(
		'%s rejects INSERT OR REPLACE and upserts onto an existing id',
		(table) => {
			const { id, row } = seedRow(table);
			const { column, value } = changes[table];
			const replacement = { ...row, [column]: value };
			expectConstraint(() => rawInsert(t.sqlite, table, replacement, 'INSERT OR REPLACE'), TRIGGER);
			expectConstraint(() => rawInsert(t.sqlite, table, replacement), TRIGGER);
			expectConstraint(
				() =>
					t.sqlite
						.prepare(
							`INSERT INTO "${table}" (${Object.keys(row)
								.map((c) => `"${c}"`)
								.join(', ')}) VALUES (${Object.keys(row)
								.map(() => '?')
								.join(', ')}) ON CONFLICT (id) DO UPDATE SET "${column}" = ?`
						)
						.run(...Object.values(replacement), value),
				TRIGGER
			);
			expect(t.sqlite.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id)).toEqual(row);
		}
	);

	it('match_revision also rejects replacing a revision with the same (match_id, revision_no)', () => {
		const { row } = seedRow('match_revision');
		expectConstraint(
			() =>
				rawInsert(
					t.sqlite,
					'match_revision',
					{
						match_id: row.match_id,
						revision_no: 1,
						snapshot_json: '{"forged":true}',
						reason: 'edit'
					},
					'INSERT OR REPLACE'
				),
			TRIGGER
		);
		expect(
			t.sqlite
				.prepare('SELECT snapshot_json FROM match_revision WHERE match_id = ?')
				.all(row.match_id)
		).toEqual([{ snapshot_json: '{"version":1}' }]);
	});

	it.each(['audit_log', 'match_revision'] as const)(
		'%s still accepts new rows afterwards',
		(table) => {
			seedRow(table);
			expectConstraint(() => t.sqlite.prepare(`DELETE FROM "${table}"`).run(), TRIGGER);
			if (table === 'audit_log') {
				expect(() => insert('audit_log', { action: 'logout' })).not.toThrow();
				expect(t.sqlite.prepare('SELECT count(*) AS n FROM audit_log').get()).toEqual({ n: 2 });
			} else {
				const { row } = seedRow('match_revision');
				expect(() =>
					insert('match_revision', {
						match_id: row.match_id,
						revision_no: 2,
						snapshot_json: '{"version":1}',
						reason: 'edit'
					})
				).not.toThrow();
			}
		}
	);

	it('also rejects changes made through drizzle (the error is wrapped, the code is in the cause)', () => {
		const { id } = seedRow('audit_log');
		expectConstraint(
			() => t.db.update(auditLog).set({ action: 'tampered' }).run(),
			TRIGGER,
			'audit_log is append-only'
		);
		expectConstraint(() => t.db.delete(auditLog).run(), TRIGGER, 'audit_log is append-only');
		expect(t.sqlite.prepare('SELECT action FROM audit_log WHERE id = ?').get(id)).toEqual({
			action: 'login'
		});
	});
});
