// Feedback notes on a real migrated database: the form, revisions, diff and restore, the outbox,
// the export, the restore check and the feedback log. All names are fictional.

import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMatchForm, type MatchFormData } from '../../src/lib/match-form';
import { createExport } from '../../src/lib/server/export/export';
import { openZip } from '../../src/lib/server/import/xlsx/zip';
import { snapshotInto } from '../../src/lib/server/db/snapshot';
import { restoreRevision, setGrade, setNote } from '../../src/lib/server/db/matches';
import { loadStatsFacts } from '../../src/lib/server/db/stats-facts';
import { loadForEdit } from '../../src/lib/server/matches/form-data';
import { buildHistory } from '../../src/lib/server/matches/history';
import { saveEdit, saveNewMatch } from '../../src/lib/server/matches/save';
import { applyOutbox, outboxSchema, type OutboxPost } from '../../src/lib/server/matches/sync';
import { runRestoreVerifyCli } from '../../src/lib/server/restore-verify-cli';
import { feedbackStats } from '../../src/lib/server/stats/feedback';
import { uuidv7 } from '../../src/lib/uuid';
import { createFileTestDb, createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
});
afterEach(() => t.close());

const context = { now: '2026-09-12T15:00:00.000Z', userId: 'owner' };

const NEW = {
	scope: 'national',
	date: '2026-09-12',
	status: 'played',
	discipline: '',
	cardsGreen: '0',
	cardsYellow: '0',
	cardsRed: '0'
};
const TOURNAMENT = { ...NEW, scope: 'international', tournament: 'Proef Cup' };

function parse(values: Record<string, string>, stored?: Record<string, string>): MatchFormData {
	const form = new FormData();
	for (const [key, value] of Object.entries(values)) form.set(key, value);
	const parsed = parseMatchForm(form, { dateRequired: true, stored });
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
	return parsed.data;
}

function create(values: Record<string, string> = {}, base: Record<string, string> = NEW) {
	const id = uuidv7();
	saveNewMatch(t.db, parse({ ...base, id, ...values }), context);
	return id;
}

/** Posts the edit form as it was loaded, with the given changes. */
function edit(id: string, changes: Record<string, string> = {}) {
	const stored = loadForEdit(t.db, id)!.values;
	return saveEdit(t.db, id, parse({ ...stored, ...changes }, stored), context);
}

const all = <T = Record<string, unknown>>(sql: string) => t.sqlite.prepare(sql).all() as T[];
const count = (table: string) => all(`SELECT * FROM ${table}`).length;
const notes = () => all('SELECT source, body FROM match_note ORDER BY source');
const latest = (id: string) => loadForEdit(t.db, id)!.values.revision;

describe('notes in the match form', () => {
	it('stores a note without a grade: no grade row, no 0', () => {
		const id = create({ 'grade.self.note': ' Eerste\r\ntweede ' });
		expect(notes()).toEqual([{ source: 'self', body: 'Eerste\ntweede' }]);
		expect(count('match_grade')).toBe(0);
		const [fact] = loadStatsFacts(t.db).matches;
		expect(fact.grades).toEqual([]);
		expect(loadForEdit(t.db, id)!.values['grade.self.note']).toBe('Eerste\ntweede');
		expect(loadForEdit(t.db, id)!.notes.self).toContain('Bewerkt op');
	});

	it('writes nothing on an unchanged save, and one revision per edit or clear', () => {
		const id = create({ 'grade.coach.note': 'Oud' });
		const before = count('match_revision');
		edit(id);
		expect(count('match_revision')).toBe(before);
		edit(id, { 'grade.coach.note': 'Nieuw' });
		expect(count('match_revision')).toBe(before + 1);
		edit(id, { 'grade.coach.note': '' });
		expect(count('match_revision')).toBe(before + 2);
		expect(notes()).toEqual([{ source: 'coach', body: '' }]);
		expect(
			all<{ json: string }>('SELECT snapshot_json AS json FROM match_revision').some((row) =>
				row.json.includes('"body":"Oud"')
			)
		).toBe(true);
	});

	it('keeps the author and date of a note that is corrected by hand', () => {
		const id = create();
		setNote(t.db, id, {
			source: 'coach',
			body: 'Uit het formulier',
			authorName: 'Carla Proef',
			authoredAt: '2026-09-13T08:00:00.000Z'
		});
		edit(id, { 'grade.coach.note': 'Verbeterd' });
		expect(all('SELECT author_name, authored_at, edited_at FROM match_note')).toEqual([
			{
				author_name: 'Carla Proef',
				authored_at: '2026-09-13T08:00:00.000Z',
				edited_at: context.now
			}
		]);
	});

	it('leaves a note that was not posted as it is', () => {
		const id = create({ 'grade.self.note': 'Blijft' });
		const stored = loadForEdit(t.db, id)!.values;
		delete stored['grade.self.note'];
		saveEdit(t.db, id, parse({ ...stored, category: 'Heren' }), context);
		expect(notes()).toEqual([{ source: 'self', body: 'Blijft' }]);
	});

	it('refuses a match with a note that is not played', () => {
		const id = create({ 'grade.self.note': 'Iets' });
		const stored = loadForEdit(t.db, id)!.values;
		delete stored['grade.self.note'];
		expect(() => saveEdit(t.db, id, parse({ ...stored, status: 'scheduled' }), context)).toThrow(
			'grades_not_played'
		);
	});

	it('saves a tournament note without a grade and keeps the earlier text', () => {
		const id = create({ tournamentNote: 'Mooi toernooi' }, TOURNAMENT);
		expect(count('tournament_grade')).toBe(0);
		const before = count('tournament_note');
		edit(id);
		expect(count('tournament_note')).toBe(before);
		edit(id, { tournamentNote: 'Zwaar toernooi' });
		edit(id, { tournamentNote: '' });
		expect(all('SELECT body, deleted_at IS NOT NULL AS gone FROM tournament_note')).toEqual([
			{ body: 'Mooi toernooi', gone: 1 },
			{ body: 'Zwaar toernooi', gone: 1 }
		]);
	});

	it('keeps an imported note on an international match editable', () => {
		const id = create({}, TOURNAMENT);
		setNote(t.db, id, { source: 'partner', body: 'Van collega' });
		expect(loadForEdit(t.db, id)!.notes.partner).toBeDefined();
		edit(id, { 'grade.partner.note': 'Verbeterd' });
		expect(notes()).toEqual([{ source: 'partner', body: 'Verbeterd' }]);
	});
});

describe('history and restore', () => {
	it('shows note changes and brings the notes of a version back', () => {
		const id = create({ 'grade.self.note': 'Eerst' });
		const version = Number(latest(id));
		edit(id, { 'grade.self.note': 'Daarna', 'grade.coach.note': 'Later' });
		expect(buildHistory(t.db, id).flatMap((entry) => entry.changes)).toContainEqual({
			label: 'Feedbacknotitie Zelf',
			before: 'Eerst',
			after: 'Daarna'
		});
		expect(restoreRevision(t.db, id, version, Number(latest(id)))).toEqual({ changed: true });
		expect(notes()).toEqual([
			{ source: 'coach', body: '' },
			{ source: 'self', body: 'Eerst' }
		]);
		expect(restoreRevision(t.db, id, version, Number(latest(id)))).toEqual({ changed: false });
	});

	it('restores a version from before the note table without clearing other notes', () => {
		const id = create();
		setGrade(t.db, id, { source: 'self', score10: 8 });
		const current = JSON.parse(
			all<{ json: string }>(
				'SELECT snapshot_json AS json FROM match_revision ORDER BY revision_no DESC'
			)[0].json
		);
		delete current.notes;
		current.grades[0].note = 'Van vroeger';
		const legacy = Number(latest(id)) + 1;
		t.sqlite
			.prepare(
				`INSERT INTO match_revision (id, match_id, revision_no, snapshot_json, reason)
				 VALUES (?, ?, ?, ?, 'edit')`
			)
			.run(uuidv7(), id, legacy, JSON.stringify(current));
		setNote(t.db, id, { source: 'coach', body: 'Blijft' });

		restoreRevision(t.db, id, legacy, Number(latest(id)));
		expect(notes()).toEqual([
			{ source: 'coach', body: 'Blijft' },
			{ source: 'self', body: 'Van vroeger' }
		]);
		const changes = buildHistory(t.db, id)[0].changes;
		expect(changes.map((change) => change.label)).toEqual(['Feedbacknotitie Zelf']);
	});
});

describe('the outbox', () => {
	function post(id: string, fields: Record<string, string>, touched = Object.keys(fields)) {
		return outboxSchema.parse({ id, userId: 'owner', mode: 'new', fields, touched });
	}
	const apply = (record: OutboxPost) => applyOutbox(t.db, record, context);

	it('writes a queued note once', () => {
		const id = uuidv7();
		const record = post(id, { ...NEW, id, 'grade.self.note': 'Onderweg' });
		expect(apply(record).status).toBe(200);
		const before = count('match_revision');
		expect(apply(record).status).toBe(200);
		expect(count('match_revision')).toBe(before);
		expect(notes()).toEqual([{ source: 'self', body: 'Onderweg' }]);
	});

	it('is not blocked by a long stored note that was not touched', () => {
		const id = create();
		const long = 'x'.repeat(20000);
		setNote(t.db, id, { source: 'self', body: long });
		const fields = { ...loadForEdit(t.db, id)!.values, category: 'Heren' };
		const record = outboxSchema.parse({
			id,
			userId: 'owner',
			mode: 'edit',
			fields,
			touched: ['category']
		});
		expect(apply(record).status).toBe(200);
		expect(notes()).toEqual([{ source: 'self', body: long }]);
	});

	it('sets and clears a tournament note', () => {
		const id = uuidv7();
		apply(post(id, { ...TOURNAMENT, id }));
		const editing = (tournamentNote: string) =>
			apply(
				outboxSchema.parse({
					id,
					userId: 'owner',
					mode: 'edit',
					fields: { tournamentNote },
					touched: ['tournamentNote']
				})
			);
		expect(editing('Notitie').status).toBe(200);
		expect(editing('').status).toBe(200);
		expect(all('SELECT * FROM tournament_note WHERE deleted_at IS NULL')).toEqual([]);
		expect(count('tournament_note')).toBe(1);
	});

	it('refuses a long value outside the note fields', () => {
		const result = outboxSchema.safeParse({
			id: uuidv7(),
			userId: 'owner',
			mode: 'new',
			fields: { category: 'x'.repeat(20000) },
			touched: []
		});
		expect(result.success).toBe(false);
	});
});

describe('the feedback log', () => {
	it('lists note-only and tournament notes and searches them', () => {
		create({ 'grade.self.note': 'Positie' });
		create({ tournamentNote: 'Sterk toernooi' }, TOURNAMENT);
		const facts = loadStatsFacts(t.db);
		const stats = feedbackStats(facts.matches, {}, facts.tournamentNotes);
		expect(stats.entries.map((entry) => [entry.source, entry.note]).sort()).toEqual([
			['self', 'Positie'],
			['tournament', 'Sterk toernooi']
		]);
		expect(
			feedbackStats(facts.matches, { q: 'sterk' }, facts.tournamentNotes).entries
		).toHaveLength(1);
		expect(
			feedbackStats(facts.matches, { source: 'self' }, facts.tournamentNotes).entries
		).toHaveLength(1);
	});
});

describe('keeping the text safe', () => {
	it('rolls a failing write back without logging the note', () => {
		const logged: unknown[] = [];
		const spies = (['log', 'warn', 'error'] as const).map((method) =>
			vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args))
		);
		t.sqlite.exec(
			"CREATE TRIGGER test_refuse BEFORE INSERT ON match_note BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		expect(() => create({ 'grade.self.note': 'geheim-woord' })).toThrow();
		expect(count('match')).toBe(0);
		expect(JSON.stringify(logged)).not.toContain('geheim-woord');
		for (const spy of spies) spy.mockRestore();
	});
});

describe('export and restore check', () => {
	it('include both note tables with their deleted rows', async () => {
		t.close();
		const file = createFileTestDb();
		t = file;
		const id = create({ tournamentNote: 'Een' }, TOURNAMENT);
		edit(id, { tournamentNote: 'Twee' });
		create({ 'grade.self.note': 'Zelf\ngezien' });

		const chunks: Buffer[] = [];
		const { stream } = createExport(t.sqlite, {
			attachmentsDir: join(dirname(file.file), 'attachments'),
			now: new Date(context.now)
		});
		for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
			chunks.push(Buffer.from(chunk));
		}
		const archive = openZip(Buffer.concat(chunks));
		const data = JSON.parse(archive.read('data.json')!.toString('utf8')) as {
			tables: Record<string, Record<string, unknown>[]>;
		};
		expect(data.tables.tournament_note.map((row) => row.body)).toEqual(['Een', 'Twee']);
		expect(data.tables.match_note.map((row) => row.body)).toEqual(['Zelf\ngezien']);
		expect(archive.read('csv/match_note.csv')!.toString('utf8')).toContain('Zelf\ngezien');

		const backup = join(dirname(file.file), 'backup.db');
		snapshotInto(t.sqlite, backup);
		const lines: string[] = [];
		const verify = () =>
			runRestoreVerifyCli({
				argv: [backup],
				env: { DATABASE_PATH: file.file },
				out: (line) => void lines.push(line),
				err: (line) => void lines.push(line)
			});
		expect(verify()).toBe(0);
		expect(lines.join('\n')).toMatch(/match_note\s+1\s+1\s+ok/);
		expect(lines.join('\n')).toMatch(/tournament_note\s+2\s+2\s+ok/);
	});
});
