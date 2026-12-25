// Feedback notes as the pages give them: the detail page, the import preview, and what a note must
// not change (averages, completeness) or reach (the server log). All names are fictional.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { load as detailLoad } from '../../src/routes/(app)/matches/[id]/+page.server';
import { load as runLoad } from '../../src/routes/(app)/import/[runId]/+page.server';
import RunPage from '../../src/routes/(app)/import/[runId]/+page.svelte';
import { nl } from '../../src/lib/i18n/nl';
import { parseMatchForm, type MatchFormData } from '../../src/lib/match-form';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { setNote } from '../../src/lib/server/db/matches';
import { loadStatsFacts } from '../../src/lib/server/db/stats-facts';
import { handleServerError } from '../../src/lib/server/errors';
import { applyRun, createUploadRun, type RunContext } from '../../src/lib/server/import/runs';
import { NO_DECISIONS } from '../../src/lib/server/import/types';
import { saveNewMatch } from '../../src/lib/server/matches/save';
import { completenessStats } from '../../src/lib/server/stats/completeness';
import { gradeStats } from '../../src/lib/server/stats/grades';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { buildFormPdf, type FormOptions } from '../helpers/refassist-pdf';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
	setAuthContext(createAuthContext({ db: t.db, config: testConfig() }));
});
afterEach(() => {
	setAuthContext(undefined);
	t.close();
});

const OWNER: App.Locals = {
	level: 'full',
	user: { id: uuidv7(), email: 'owner@example.test', totpEnabled: true },
	session: null
};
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

function parse(values: Record<string, string>): MatchFormData {
	const form = new FormData();
	for (const [key, value] of Object.entries(values)) form.set(key, value);
	const parsed = parseMatchForm(form, { dateRequired: true });
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
	return parsed.data;
}

function create(values: Record<string, string>) {
	const id = uuidv7();
	saveNewMatch(t.db, parse({ ...NEW, ...values, id }), context);
	return id;
}

async function call(load: unknown, path: string, params: Record<string, string>) {
	const { event } = fakeEvent({ method: 'GET', path, locals: OWNER });
	return (load as (event: never) => unknown)({ ...event, params } as never);
}

const detail = async (id: string) =>
	(await call(detailLoad, `/matches/${id}`, { id })) as {
		notes: { label: string; body: string; meta: string }[];
		tournamentGrade: string | null;
	};

describe('the notes on the detail page', () => {
	it('come with author and date when known, and with their line breaks', async () => {
		const id = create({});
		setNote(t.db, id, {
			source: 'coach',
			body: 'Regel een\nRegel twee',
			authorName: 'Carla Proef',
			authoredAt: '2026-09-13T08:00:00.000Z'
		});
		setNote(t.db, id, { source: 'self', body: '' });
		expect((await detail(id)).notes).toEqual([
			{
				label: nl.history.sources.coach,
				body: 'Regel een\nRegel twee',
				meta: expect.stringMatching(/^Door Carla Proef op .*2026/)
			}
		]);
	});

	it('include the tournament note next to a tournament grade', async () => {
		const id = create({
			scope: 'international',
			tournament: 'Proef Cup',
			tournamentGrade: '8',
			tournamentNote: 'Sterk'
		});
		const data = await detail(id);
		expect(data.tournamentGrade).not.toBeNull();
		expect(data.notes).toMatchObject([{ label: nl.detail.tournament, body: 'Sterk' }]);
	});
});

describe('a note without a grade', () => {
	it('leaves averages and completeness as they were', () => {
		create({ 'grade.coach.score': '8' });
		const second = create({});
		const figures = () => {
			const { matches, tournaments } = loadStatsFacts(t.db);
			return { grades: gradeStats(matches, tournaments), completeness: completenessStats(matches) };
		};
		const before = figures();
		for (const source of ['self', 'partner', 'coach', 'home_team', 'away_team'] as const) {
			setNote(t.db, second, { source, body: `Over ${source}` });
		}
		expect(figures()).toEqual(before);
	});
});

describe('the server log', () => {
	it('gets no note text from a failed write', () => {
		t.sqlite.exec(
			"CREATE TRIGGER test_refuse BEFORE INSERT ON match_note BEGIN SELECT RAISE(ABORT, 'no'); END"
		);
		let failure: unknown;
		try {
			create({ 'grade.self.note': 'geheim-woord\n    at geheim-regel' });
		} catch (error) {
			failure = error;
		}
		expect(failure).toBeDefined();
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		handleServerError({
			error: failure,
			status: 500,
			message: 'x',
			event: { route: { id: '/(app)/matches/new' } } as never
		});
		expect(logged).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(logged.mock.calls)).not.toContain('geheim');
		logged.mockRestore();
	});
});

describe('the import preview of a hand-edited note', () => {
	it('shows both texts, escaped, with keeping as the default', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'knhb-attachments-'));
		const run: RunContext = {
			db: t.db,
			now: () => new Date('2026-09-14T10:00:00.000Z'),
			userId: null,
			attachmentsDir: dir
		};
		const upload = (note: string, options: Partial<FormOptions> = {}) =>
			createUploadRun(run, [
				{
					name: 'self.pdf',
					bytes: buildFormPdf({
						kind: 'self',
						template: 'T2',
						author: 'Test Umpire',
						people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' },
						note,
						...options
					})
				}
			]);
		try {
			const first = await upload('Eerste');
			if (!first.closed) applyRun(run, first.runId, NO_DECISIONS);
			const match = t.sqlite.prepare('SELECT id FROM match').get() as { id: string };
			setNote(t.db, match.id, {
				source: 'self',
				body: 'Zelf <b>verbeterd</b>',
				editedAt: context.now
			});
			const second = await upload('Ander formulier', { scores: [5, 5, 5, 5] });
			const data = await call(runLoad, `/import/${second.runId}`, { runId: second.runId });
			const { body } = render(RunPage, { props: { data, form: null } as never });
			expect(body).toContain(nl.import.noteConflict.heading);
			expect(body).toContain('Zelf &lt;b>verbeterd&lt;/b>');
			expect(body).toContain('Ander formulier');
			expect(body).toMatch(/name="note\.[^"]+" value="keep" checked/);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
