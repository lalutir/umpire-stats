// The tournament pages and the suggestion controls of the previews, as the server renders them,
// with the posts of their forms. All names are fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load as runLoad } from '../../src/routes/(app)/import/[runId]/+page.server';
import RunPage from '../../src/routes/(app)/import/[runId]/+page.svelte';
import { load as refassistLoad } from '../../src/routes/(app)/import/refassist/[runId]/+page.server';
import RefassistPage from '../../src/routes/(app)/import/refassist/[runId]/+page.svelte';
import { actions, load as pageLoad } from '../../src/routes/(app)/tournaments/[id]/+page.server';
import TournamentPage from '../../src/routes/(app)/tournaments/[id]/+page.svelte';
import {
	actions as backfillActions,
	load as backfillLoad
} from '../../src/routes/(app)/tournaments/suggestions/+page.server';
import BackfillPage from '../../src/routes/(app)/tournaments/suggestions/+page.svelte';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { createFeedbackEntry } from '../../src/lib/server/db/feedback-entries';
import {
	createMatch,
	setGrade,
	setNote,
	softDeleteMatch,
	updateMatch
} from '../../src/lib/server/db/matches';
import { createTournament, addDay, listTournaments } from '../../src/lib/server/db/tournaments';
import { findOrCreateSeason } from '../../src/lib/server/import/entities';
import {
	applyRefassistRun,
	createRefassistRun
} from '../../src/lib/server/import/refassist/lifecycle';
import { NO_DECISIONS } from '../../src/lib/server/import/types';
import { createUploadRun, type RunContext } from '../../src/lib/server/import/runs';
import { ACTION } from '../../src/lib/urls';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { matchCardHtml, pageBytes, tournamentCardHtml } from '../helpers/refassist-page';
import { buildFormPdf } from '../helpers/refassist-pdf';
import { createTestDb, rawInsert, type TestDb } from '../helpers/test-db';

const NOW = '2026-09-14T10:00:00.000Z';
const OWNER: App.Locals = {
	level: 'full',
	user: { id: uuidv7(), email: 'owner@example.test', totpEnabled: true },
	session: null
};

let t: TestDb;
let seasonId: string;
beforeEach(() => {
	t = createTestDb();
	setAuthContext(createAuthContext({ db: t.db, config: testConfig(), now: () => new Date(NOW) }));
	seasonId = findOrCreateSeason(t.db, '2026-2027', NOW);
});
afterEach(() => {
	setAuthContext(undefined);
	t.close();
});

const manage = () => ({ db: t.db, now: () => new Date(NOW), userId: null });
const count = (table: string, where = '') =>
	(t.sqlite.prepare(`SELECT count(*) n FROM ${table} ${where}`).get() as { n: number }).n;

async function call(load: unknown, path: string, params: Record<string, string> = {}) {
	const { event } = fakeEvent({ method: 'GET', path, locals: OWNER });
	return (load as (event: unknown) => unknown)({ ...event, params });
}

/** Posts a form; a redirect comes back as its target. */
async function post(
	action: unknown,
	params: Record<string, string>,
	form: Record<string, string>,
	locals: App.Locals = OWNER
) {
	const { event } = fakeEvent({ method: 'POST', path: '/', locals, form });
	try {
		return (await (action as (event: unknown) => unknown)({ ...event, params })) as {
			status: number;
			data: Record<string, unknown>;
		};
	} catch (thrown) {
		if (isRedirect(thrown)) return { status: thrown.status, data: { to: thrown.location } };
		if (isHttpError(thrown)) return { status: thrown.status, data: {} };
		throw thrown;
	}
}

const html = (component: unknown, data: unknown) =>
	render(component as typeof TournamentPage, { props: { data, form: null } as never }).body;

interface PageData {
	groups: { label: string; matches: Record<string, unknown>[] }[];
	totals: unknown;
	tournamentGrade: string | null;
	tournamentNote: string | null;
}

describe('the tournament page', () => {
	const page = async (id: string) =>
		(await call(pageLoad, `/tournaments/${id}`, { id })) as PageData;

	it('shows rounds, cards, partners, grades and feedback, without deleted matches', async () => {
		const id = createTournament(manage(), {
			name: 'NK Proef',
			season: seasonId,
			discipline: null,
			scope: 'national',
			venue: null,
			competition: null
		});
		const day = addDay(manage(), id, '2026-09-12');
		const partnerId = rawInsert(t.sqlite, 'person', {
			display_name: 'Bea Proef',
			normalized_name: 'bea proef'
		});
		const base = { seasonId, scope: 'national' as const, matchDate: '2026-09-12' };
		const link = { tournamentId: id, tournamentDayId: day };
		const known = createMatch(t.db, {
			...base,
			...link,
			round: 'Finale',
			partnerId,
			cardsGreen: 2,
			cardsYellow: 1,
			cardsRed: 0,
			notes: 'Wedstrijdnotitie'
		});
		createMatch(t.db, { ...base, ...link, round: 'Poule', partnerId });
		const removed = createMatch(t.db, { ...base, ...link, round: 'Weg', cardsRed: 3 });
		softDeleteMatch(t.db, removed.id);
		setGrade(t.db, known.id, { source: 'self', score10: 7.5 });
		setNote(t.db, known.id, { source: 'coach', body: 'Coachnotitie' });
		createFeedbackEntry(t.db, uuidv7(), {
			entryDate: '2026-09-12',
			fromKind: 'coach',
			fromName: null,
			item: null,
			type: 'tip',
			text: 'Losse tip',
			matchId: known.id
		});

		const data = await page(id);
		expect(data.totals).toEqual({
			cards: { green: 2, yellow: 1, red: 0, known: 1, total: 2 },
			partners: [{ name: 'Bea Proef', count: 2 }]
		});
		const body = html(TournamentPage, data);
		for (const text of [
			'12-09-2026',
			'Finale',
			'Poule',
			'Bea Proef',
			'7,5',
			'Wedstrijdnotitie',
			'Coachnotitie',
			'Losse tip'
		]) {
			expect(body).toContain(text);
		}
		expect(body).not.toContain('Weg');
		expect(data.tournamentGrade).toBeNull();
	});

	it('shows the international grade and note once', async () => {
		const competitionId = rawInsert(t.sqlite, 'competition', {
			name: 'Proef Cup',
			season_id: seasonId,
			scope: 'international'
		});
		rawInsert(t.sqlite, 'tournament_grade', {
			competition_id: competitionId,
			season_id: seasonId,
			score_10: 8.25
		});
		rawInsert(t.sqlite, 'tournament_note', {
			competition_id: competitionId,
			season_id: seasonId,
			body: 'Toernooinotitie'
		});
		const id = createTournament(manage(), {
			name: 'Proef Cup',
			season: seasonId,
			discipline: null,
			scope: 'international',
			venue: null,
			competition: competitionId
		});
		for (const round of ['Poule', 'Finale']) {
			createMatch(t.db, {
				seasonId,
				competitionId,
				scope: 'international',
				tournamentId: id,
				round
			});
		}
		const body = html(TournamentPage, await page(id));
		expect(body.split('8,25')).toHaveLength(2);
		expect(body.split('Toernooinotitie')).toHaveLength(2);
	});

	it('takes the posts of its forms from the owner only, and refuses what does not fit', async () => {
		const id = createTournament(manage(), {
			name: 'NK Proef',
			season: seasonId,
			discipline: null,
			scope: 'national',
			venue: null,
			competition: null
		});
		const add = actions[ACTION.addDay];
		const anonymous: App.Locals = { level: 'anonymous', user: null, session: null };
		expect((await post(add, { id }, { date: '2026-09-12' }, anonymous)).status).toBe(403);
		expect((await post(add, { id }, { date: '2027-09-12' })).status).toBe(400);
		expect((await post(add, { id: 'x' }, { date: '2026-09-12' })).status).toBe(404);
		expect(count('tournament_day')).toBe(0);
		expect((await post(add, { id }, { date: '2026-09-12' })).status).toBe(303);
		const day = listTournaments(t.db)[0].days[0].id;
		await post(actions[ACTION.saveNote], { id }, { day, body: 'Regel een\r\nRegel twee' });
		expect(t.sqlite.prepare('SELECT body FROM tournament_day_note').get()).toEqual({
			body: 'Regel een\nRegel twee'
		});
		await post(actions[ACTION.deleteDay], { id }, { day });
		expect((await post(actions[ACTION.delete], { id }, {})).status).toBe(303);
		expect(listTournaments(t.db)).toEqual([]);
		expect(count('tournament')).toBe(1);
		await expect(page(id)).rejects.toMatchObject({ status: 404 });
	});
});

describe('the backfill page', () => {
	it('shows the proposals, writes the confirmed ones and refuses a stale form', async () => {
		const imported: RunContext = {
			db: t.db,
			now: () => new Date(NOW),
			userId: null,
			attachmentsDir: 'unused'
		};
		const bytes = pageBytes(
			tournamentCardHtml({ title: 'NK Proef', range: 'za 20 jun - zo 21 jun 2026' }),
			matchCardHtml({ id: '1', date: 'za 20 jun 2026', venue: 'Proefpark' })
		);
		const { runId } = createRefassistRun(imported, { name: 'a.htm', bytes });
		// confirmed without a tournament, as before tournaments existed
		applyRefassistRun(imported, runId, NO_DECISIONS);
		const match = t.sqlite.prepare('SELECT id FROM match').get() as { id: string };
		const data = (await call(backfillLoad, '/tournaments/suggestions')) as {
			matches: { ref: string; revision: number }[];
		};
		const [{ ref, revision }] = data.matches;
		const body = html(BackfillPage, data);
		expect(body).toContain(`name="event.${ref}"`);
		expect(body).toContain(`name="revision.${ref}"`);
		expect(body).toMatch(/<option value="new" selected/);
		expect(body).toMatch(/value="NK Proef"/);

		updateMatch(t.db, match.id, { notes: 'Intussen' });
		const form = { [`event.${ref}`]: 'new', [`revision.${ref}`]: String(revision) };
		const confirm = backfillActions[ACTION.confirm];
		expect((await post(confirm, {}, form)).status).toBe(409);
		expect(count('tournament')).toBe(0);
		expect(
			(await post(confirm, {}, { ...form, [`revision.${ref}`]: String(revision + 1) })).status
		).toBe(303);
		expect(count('tournament')).toBe(1);
	});
});

describe('the import previews', () => {
	let dir: string;
	let run: RunContext;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'knhb-attachments-'));
		run = { db: t.db, now: () => new Date(NOW), userId: null, attachmentsDir: dir };
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	const expectControls = (body: string, name: string) => {
		expect(body).toMatch(/name="event\.[0-9a-f]+"/);
		expect(body).toMatch(/<option value="new" selected/);
		expect(body).toContain('<option value="none"');
		expect(body).toMatch(/name="ename\.[0-9a-f]+"/);
		expect(body).toContain(`value="${name}"`);
	};

	it('offer the suggestion of a feedback PDF', async () => {
		const bytes = buildFormPdf({
			kind: 'self',
			template: 'T2',
			author: 'Test Umpire',
			people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' },
			klasse: 'NK Jongens O14'
		});
		const { runId } = await createUploadRun(run, [{ name: 'a.pdf', bytes }]);
		const data = await call(runLoad, `/import/${runId}`, { runId });
		expectControls(html(RunPage, data), 'NK Jongens O14');
	});

	it('offer the suggestion of a RefAssist page', async () => {
		const bytes = pageBytes(
			tournamentCardHtml({ title: 'NK Proef', range: 'za 20 jun - zo 21 jun 2026' }),
			matchCardHtml({ id: '1', date: 'za 20 jun 2026', venue: 'Proefpark' })
		);
		const { runId } = createRefassistRun(run, { name: 'a.htm', bytes });
		const data = await call(refassistLoad, `/import/refassist/${runId}`, { runId });
		expectControls(html(RefassistPage, data), 'NK Proef');
	});
});
