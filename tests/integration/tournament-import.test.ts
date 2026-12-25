// Tournament suggestions in the PDF and RefAssist previews, their confirmation and undo. Every PDF
// and page is built in code and every name is fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setDayNote, listTournaments, updateDay } from '../../src/lib/server/db/tournaments';
import {
	applyRun,
	createUploadRun,
	previewRun,
	undoRun,
	UndoBlockedError,
	type RunContext
} from '../../src/lib/server/import/runs';
import { undoRefassistRun } from '../../src/lib/server/import/refassist/lifecycle';
import {
	InvalidDecisionError,
	NO_DECISIONS,
	type Decisions
} from '../../src/lib/server/import/types';
import { updateMatch } from '../../src/lib/server/db/matches';
import { buildFormPdf, type FormOptions } from '../helpers/refassist-pdf';
import { createRefassistEnv } from '../helpers/refassist-env';
import { matchCardHtml, tournamentCardHtml } from '../helpers/refassist-page';
import { createTestDb, type TestDb } from '../helpers/test-db';

const PEOPLE = { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' };
const form = (options: Partial<FormOptions> = {}) =>
	buildFormPdf({
		kind: 'self',
		template: 'T2',
		author: 'Test Umpire',
		people: PEOPLE,
		start: '13-09-2026 10:30',
		...options
	});

describe('feedback PDF import', () => {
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

	const count = (table: string, where = '') =>
		(t.sqlite.prepare(`SELECT count(*) n FROM ${table} ${where}`).get() as { n: number }).n;
	const upload = async (bytes: Uint8Array) =>
		(await createUploadRun(ctx, [{ name: 'a.pdf', bytes }])).runId;
	const preview = (runId: string, decisions: Decisions = NO_DECISIONS) =>
		previewRun(t.db, runId, decisions, ctx.now().toISOString()).outcome;
	const choose = (runId: string): Decisions => ({
		...NO_DECISIONS,
		events: Object.fromEntries(preview(runId).events!.map((e) => [e.ref, e.value]))
	});

	it.each([
		['a poule phase', { klasse: 'Jongens O14 - Poulefase' }],
		['an NK', { klasse: 'NK Jongens O14' }],
		[
			'an official',
			{ people: { ...PEOPLE, extra: [{ role: 'Bondgedelegeerde 1', name: 'Test Delegate' }] } }
		],
		[
			'a site lead',
			{ people: { ...PEOPLE, extra: [{ role: 'Locatieleiding', name: 'Test Lead' }] } }
		]
	])('suggests a tournament for %s', async (_name, options) => {
		const runId = await upload(form(options));
		expect(preview(runId).events).toMatchObject([{ value: 'new', date: '2026-09-13' }]);
		// a preview writes nothing
		expect(count('tournament')).toBe(0);
	});

	it('suggests nothing for a single league match', async () => {
		expect(preview(await upload(form())).events).toEqual([]);
	});

	it('writes only what was decided, once, and takes it back on undo', async () => {
		const bytes = form({ klasse: 'NK Jongens O14' });
		const ignored = await upload(bytes);
		applyRun(ctx, ignored, NO_DECISIONS);
		expect(count('tournament')).toBe(0);
		undoRun(ctx, ignored);

		const runId = await upload(bytes);
		const ref = preview(runId).events![0].ref;
		expect(() =>
			applyRun(ctx, runId, { ...NO_DECISIONS, events: { [ref]: crypto.randomUUID() } })
		).toThrow(InvalidDecisionError);
		applyRun(ctx, runId, choose(runId));
		expect(listTournaments(t.db)).toMatchObject([
			{ name: 'NK Jongens O14', days: [{ date: '2026-09-13' }] }
		]);
		expect(count('match', 'WHERE tournament_day_id IS NOT NULL')).toBe(1);

		const revisions = count('match_revision');
		const again = await createUploadRun(ctx, [{ name: 'a.pdf', bytes }]);
		if (!again.closed) applyRun(ctx, again.runId, NO_DECISIONS);
		expect([count('tournament'), count('tournament_day'), count('match_revision')]).toEqual([
			1,
			1,
			revisions
		]);

		undoRun(ctx, runId);
		expect(listTournaments(t.db)).toEqual([]);
		expect(count('tournament_day', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(count('match', 'WHERE tournament_id IS NOT NULL AND deleted_at IS NULL')).toBe(0);
		expect([count('tournament'), count('tournament_day')]).toEqual([1, 1]);
	});

	it('leaves a proposal set to none alone, and takes a changed name', async () => {
		const none = await upload(form({ klasse: 'NK Jongens O14' }));
		const [event] = preview(none).events!;
		applyRun(ctx, none, { ...NO_DECISIONS, events: { [event.ref]: 'none' } });
		expect([count('match'), count('tournament'), count('tournament_day')]).toEqual([1, 0, 0]);
		undoRun(ctx, none);

		const named = await upload(form({ klasse: 'NK Jongens O14' }));
		const [again] = preview(named).events!;
		applyRun(ctx, named, {
			...NO_DECISIONS,
			events: { [again.ref]: 'new' },
			eventNames: { [again.proposalRef]: 'Eigen naam' }
		});
		expect(listTournaments(t.db)).toMatchObject([{ name: 'Eigen naam' }]);
	});

	it('offers two matches on one date and venue unselected, and links them only when chosen', async () => {
		const files = [
			{ name: 'a.pdf', bytes: form() },
			{
				name: 'b.pdf',
				bytes: form({ start: '13-09-2026 12:30', home: 'Proef Drie', away: 'Proef Vier' })
			}
		];
		const first = (await createUploadRun(ctx, files)).runId;
		const events = preview(first).events!;
		expect(events.map((e) => [e.value, e.signals])).toEqual([
			['none', ['same_day']],
			['none', ['same_day']]
		]);
		applyRun(ctx, first, choose(first));
		expect([count('match'), count('tournament')]).toEqual([2, 0]);
		undoRun(ctx, first);

		const second = (await createUploadRun(ctx, files)).runId;
		const offered = preview(second).events!;
		applyRun(ctx, second, {
			...NO_DECISIONS,
			events: Object.fromEntries(offered.map((e) => [e.ref, 'new']))
		});
		expect([count('tournament'), count('tournament_day')]).toEqual([1, 1]);
		expect(count('match', 'WHERE tournament_id IS NOT NULL AND deleted_at IS NULL')).toBe(2);
	});

	it('refuses to undo once a linked match was changed', async () => {
		const runId = await upload(form({ klasse: 'NK Jongens O14' }));
		applyRun(ctx, runId, choose(runId));
		const { id } = t.sqlite.prepare('SELECT id FROM match').get() as { id: string };
		updateMatch(t.db, id, { notes: 'Intussen' });
		expect(() => undoRun(ctx, runId)).toThrow(UndoBlockedError);
		expect(listTournaments(t.db)).toHaveLength(1);
		expect(count('match', 'WHERE tournament_id IS NOT NULL')).toBe(1);
	});

	it('keeps a tournament the owner has added a note to', async () => {
		const runId = await upload(form({ klasse: 'NK Jongens O14' }));
		applyRun(ctx, runId, choose(runId));
		const [row] = listTournaments(t.db);
		setDayNote({ db: t.db, now: ctx.now, userId: null }, row.id, row.days[0].id, 'Blijft');
		undoRun(ctx, runId);
		expect(listTournaments(t.db)).toMatchObject([{ days: [{ date: '2026-09-13' }] }]);
	});
});

describe('RefAssist import', () => {
	const card = tournamentCardHtml({ title: 'NK Proef', range: 'za 20 jun - zo 21 jun 2026' });
	const matchCard = matchCardHtml({
		id: '1001',
		home: 'Proef JO14-1',
		away: 'Test JO14-1',
		date: 'za 20 jun 2026',
		venue: 'Proefpark'
	});

	it('takes name and range from the tournament card, and only for match cards in it', () => {
		const env = createRefassistEnv();
		const alone = env.upload(card);
		// nothing to decide, so the page is applied at once
		expect(alone.closed).toBe(true);
		expect(env.count('tournament')).toBe(0);

		const { runId } = env.upload(card, matchCard);
		const [event] = env.preview(runId).events!;
		expect(event).toMatchObject({ name: 'NK Proef', value: 'new', signals: ['card'] });
		env.apply(runId, { ...NO_DECISIONS, events: { [event.ref]: event.value } });
		expect([env.count('tournament'), env.count('tournament_day')]).toEqual([1, 1]);

		env.importPage([card, matchCard]);
		expect([env.count('tournament'), env.count('tournament_day')]).toEqual([1, 1]);

		undoRefassistRun(env.ctx, runId);
		expect(env.count('tournament', 'WHERE deleted_at IS NULL')).toBe(0);
		env.t.close();
	});

	it('can still be undone when the owner has redated the day it left behind', () => {
		const env = createRefassistEnv();
		const { runId } = env.upload(card, matchCard);
		const [event] = env.preview(runId).events!;
		env.apply(runId, { ...NO_DECISIONS, events: { [event.ref]: event.value } });

		const moved = matchCardHtml({
			id: '1001',
			home: 'Proef JO14-1',
			away: 'Test JO14-1',
			date: 'zo 21 jun 2026',
			venue: 'Proefpark'
		});
		const second = env.upload(moved).runId;
		const changed = env.preview(second).rows.find((row) => row.diffs.length > 0)!;
		env.apply(second, { ...NO_DECISIONS, rows: { [changed.ref!]: 'apply' } });
		const [row] = listTournaments(env.t.db);
		updateDay(
			{ db: env.t.db, now: env.ctx.now, userId: null },
			row.id,
			row.days[0].id,
			'2026-06-19'
		);

		undoRefassistRun(env.ctx, second);
		expect(
			env.rows('SELECT match_date, tournament_id, tournament_day_id FROM match')
		).toMatchObject([{ match_date: '2026-06-20', tournament_id: row.id, tournament_day_id: null }]);
		env.t.close();
	});
});
