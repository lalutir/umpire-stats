// The note of a feedback form against a note already stored: hand-edited text is only replaced
// when the owner says so. Every PDF is built in code and every name is fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMatch, setNote } from '../../src/lib/server/db/matches';
import { decisionsFrom, decisionsToSearch } from '../../src/lib/server/import/decisions';
import {
	applyRun,
	createUploadRun,
	getRun,
	previewRun,
	undoRun,
	type RunContext
} from '../../src/lib/server/import/runs';
import { createTeam, findOrCreateSeason } from '../../src/lib/server/import/entities';
import { NO_DECISIONS, type Decisions } from '../../src/lib/server/import/types';
import { internalQuery, toPublic } from '../../src/lib/urls';
import { buildFormPdf, FORM_DEFAULTS, type FormOptions } from '../helpers/refassist-pdf';
import { createTestDb, type TestDb } from '../helpers/test-db';

const OWNER = 'Test Umpire';
const PEOPLE = { umpire1: 'Test Partner', umpire2: OWNER, coach: 'Test Coach' };

const self = (note: string | null, options: Partial<FormOptions> = {}) => [
	{
		name: 'self.pdf',
		bytes: buildFormPdf({
			kind: 'self',
			template: 'T2',
			author: OWNER,
			people: PEOPLE,
			note,
			...options
		})
	}
];

let t: TestDb;
let dir: string;
let ctx: RunContext;

beforeEach(() => {
	t = createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'knhb-attachments-'));
	ctx = {
		db: t.db,
		now: () => new Date('2026-09-14T10:00:00.000Z'),
		userId: null,
		attachmentsDir: dir
	};
});
afterEach(() => {
	t.close();
	rmSync(dir, { recursive: true, force: true });
});

const note = () =>
	t.sqlite
		.prepare('SELECT body, author_name, edited_at FROM match_note WHERE deleted_at IS NULL')
		.get() as { body: string; author_name: string | null; edited_at: string | null } | undefined;
const matchId = () => (t.sqlite.prepare('SELECT id FROM match').get() as { id: string }).id;
const grade = () =>
	t.sqlite.prepare('SELECT score_10 FROM match_grade WHERE deleted_at IS NULL').get();

async function upload(text: string | null, options: Partial<FormOptions> = {}) {
	const { runId, closed } = await createUploadRun(ctx, self(text, options));
	return { runId, closed };
}

async function imported(text: string | null) {
	const { runId, closed } = await upload(text);
	if (!closed) applyRun(ctx, runId, NO_DECISIONS);
	return runId;
}

const byHand = (body: string) =>
	setNote(t.db, matchId(), { source: 'self', body, editedAt: '2026-09-15T10:00:00.000Z' });

const replaceAll = (runId: string): Decisions => ({
	...NO_DECISIONS,
	notes: Object.fromEntries(
		previewRun(t.db, runId, NO_DECISIONS)
			.outcome.groups.flatMap((group) => group.noteConflicts)
			.map((conflict) => [conflict.ref, 'replace' as const])
	)
});

describe('the note of an imported form', () => {
	it('is stored with its author and undone with the run', async () => {
		const runId = await imported('Uit het formulier');
		expect(note()).toEqual({ body: 'Uit het formulier', author_name: OWNER, edited_at: null });
		expect(t.sqlite.prepare('SELECT note FROM match_grade WHERE note IS NOT NULL').all()).toEqual(
			[]
		);
		undoRun(ctx, runId);
		expect(note()).toBeUndefined();
	});

	it('follows a replaced grade when it was not edited by hand', async () => {
		await imported('Eerste');
		const { runId } = await upload('Tweede', { scores: [5, 5, 5, 5] });
		const { outcome } = previewRun(t.db, runId, NO_DECISIONS);
		// The grade is kept by default, and so is its note.
		expect(outcome.groups[0].noteConflicts).toEqual([]);
		const group = outcome.groups[0].id;
		applyRun(ctx, runId, { ...NO_DECISIONS, grades: { [`${group}:self`]: 'replace' } });
		expect(note()?.body).toBe('Tweede');
		undoRun(ctx, runId);
		expect(note()?.body).toBe('Eerste');
	});

	it.each([
		['same grade, other file', {}],
		['other grade, kept', { scores: [5, 5, 5, 5] }]
	])('asks before replacing a hand-edited note: %s', async (_name, options) => {
		await imported('Eerste');
		byHand('Zelf verbeterd');
		const before = grade();
		const { runId, closed } = await upload('Ander formulier', options);
		expect(closed).toBe(false);
		expect(previewRun(t.db, runId, NO_DECISIONS).outcome.groups[0].noteConflicts).toMatchObject([
			{ existing: 'Zelf verbeterd', incoming: 'Ander formulier', decision: 'keep' }
		]);
		applyRun(ctx, runId, NO_DECISIONS);
		expect(note()?.body).toBe('Zelf verbeterd');
		expect(grade()).toEqual(before);
	});

	it('replaces it when chosen, and an undo puts the hand edit back', async () => {
		await imported('Eerste');
		byHand('Zelf verbeterd');
		const { runId } = await upload('Ander formulier', { scores: [5, 5, 5, 5] });
		applyRun(ctx, runId, replaceAll(runId));
		expect(note()).toMatchObject({ body: 'Ander formulier', edited_at: null });
		expect(getRun(t.db, runId).run.rowsUpdated).toBe(1);
		undoRun(ctx, runId);
		expect(note()).toMatchObject({
			body: 'Zelf verbeterd',
			edited_at: '2026-09-15T10:00:00.000Z'
		});
	});

	it('ignores a choice made before a newer hand edit', async () => {
		await imported('Eerste');
		byHand('Zelf verbeterd');
		const { runId } = await upload('Ander formulier', { scores: [5, 5, 5, 5] });
		const stale = replaceAll(runId);
		byHand('Nog nieuwer');
		applyRun(ctx, runId, stale);
		expect(note()?.body).toBe('Nog nieuwer');
	});

	it('never blanks a note when the form has none', async () => {
		await imported('Eerste');
		const { runId, closed } = await upload(null, { scores: [5, 5, 5, 5] });
		const group = previewRun(t.db, runId, NO_DECISIONS).outcome.groups[0];
		expect(closed).toBe(false);
		applyRun(ctx, runId, { ...NO_DECISIONS, grades: { [`${group.id}:self`]: 'replace' } });
		expect(note()?.body).toBe('Eerste');
	});

	it('asks when a form is linked to a match with a note typed by hand', async () => {
		const seasonId = findOrCreateSeason(t.db, '2026-2027', ctx.now().toISOString());
		const byForm = createMatch(t.db, {
			source: 'manual',
			seasonId,
			scope: 'national',
			status: 'played',
			matchDate: '2026-09-13',
			homeTeamId: createTeam(t.db, FORM_DEFAULTS.home, ctx.now().toISOString()).id,
			awayTeamId: createTeam(t.db, FORM_DEFAULTS.away, ctx.now().toISOString()).id
		}).id;
		setNote(t.db, byForm, {
			source: 'self',
			body: 'Zelf getypt',
			editedAt: '2026-09-13T12:00:00.000Z'
		});
		const { runId } = await upload('Uit het formulier');
		const group = previewRun(t.db, runId, NO_DECISIONS).outcome.groups[0];
		const linked = { ...NO_DECISIONS, links: { [group.id]: byForm } };
		expect(previewRun(t.db, runId, linked).outcome.groups[0].noteConflicts).toMatchObject([
			{ existing: 'Zelf getypt', incoming: 'Uit het formulier' }
		]);
		applyRun(ctx, runId, linked);
		expect(note()?.body).toBe('Zelf getypt');
		expect(t.sqlite.prepare('SELECT count(*) AS n FROM match').get()).toEqual({ n: 1 });
	});

	it('keeps a choice through the Dutch query names of the preview address', () => {
		const decisions: Decisions = { ...NO_DECISIONS, notes: { '0123456789ab': 'replace' } };
		const address = toPublic(`/import/x?${decisionsToSearch(decisions)}`);
		expect(address).toContain('notitie.0123456789ab=vervangen');
		const back = internalQuery(new URLSearchParams(address.split('?')[1]));
		expect(decisionsFrom(back.entries()).notes).toEqual(decisions.notes);
	});
});
