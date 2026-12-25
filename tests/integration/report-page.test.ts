// The season report page called the way SvelteKit calls it, on a real database. Fictional names.

import { isRedirect } from '@sveltejs/kit';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as reportPage from '../../src/routes/(app)/report/+page.server';
import ReportView from '../../src/routes/(app)/report/+page.svelte';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import {
	createFeedbackEntry,
	setPointStatus,
	softDeleteFeedbackEntry
} from '../../src/lib/server/db/feedback-entries';
import {
	createMatch,
	setGrade,
	setNote,
	softDeleteGrade,
	softDeleteMatch,
	updateMatch,
	type NewMatchInput
} from '../../src/lib/server/db/matches';
import { createTournament } from '../../src/lib/server/db/tournaments';
import { fill } from '../../src/lib/i18n/format';
import { nl } from '../../src/lib/i18n/nl';
import { uuidv7 } from '../../src/lib/uuid';
import { fakeClock, testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { createTestDb, rawInsert, type TestDb } from '../helpers/test-db';

let t: TestDb;
let seasonId: string;
beforeEach(() => {
	t = createTestDb();
	const now = fakeClock('2026-12-25T10:00:00.000Z');
	setAuthContext(createAuthContext({ db: t.db, config: testConfig(), now }));
	seasonId = rawInsert(t.sqlite, 'season', { label: '2026-2027' });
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
const ANONYMOUS: App.Locals = { level: 'anonymous', user: null, session: null };

function load(search = '', locals: App.Locals = OWNER) {
	const path = `/seizoensverslag${search}`;
	const { event } = fakeEvent({ path, locals });
	// PageData also holds the layout's part, which this page does not read.
	return reportPage.load(event as never) as unknown as ComponentProps<typeof ReportView>['data'];
}

/** The page as the browser gets it, without the comments Svelte leaves for hydration. */
function html(search = '') {
	const url = new URL(`/seizoensverslag${search}`, 'http://localhost');
	const context = new Map([['__request__', { page: { url } }]]);
	const out = render(ReportView, { props: { data: load(search) }, context });
	return (out.head + out.body).replace(/<!--.*?-->/gs, '');
}

function match(values: Partial<NewMatchInput> = {}) {
	return createMatch(t.db, {
		seasonId,
		scope: 'national',
		source: 'manual',
		matchDate: '2026-09-12',
		status: 'played',
		discipline: 'outdoor',
		...values
	}).id;
}

function seed() {
	const home = rawInsert(t.sqlite, 'team', { name: 'Testteam Rood' });
	const away = rawInsert(t.sqlite, 'team', { name: 'Testteam Blauw' });
	const partner = rawInsert(t.sqlite, 'person', {
		display_name: 'Paul Partner',
		normalized_name: 'paul partner'
	});
	const id = match({
		homeTeamId: home,
		awayTeamId: away,
		partnerId: partner,
		cardsGreen: 1,
		cardsYellow: 0,
		cardsRed: 0
	});
	setGrade(t.db, id, { source: 'coach', score10: 7, authorName: 'Carla Coach' });
	setNote(t.db, id, { source: 'coach', body: 'QUOTE-coach <b>', authorName: 'Carla Coach' });
	const entryId = uuidv7();
	createFeedbackEntry(t.db, entryId, {
		entryDate: '2026-09-13',
		fromKind: 'colleague',
		fromName: 'Piet Collega',
		type: 'tip',
		item: null,
		matchId: id,
		text: 'TIP-collega'
	});
	setPointStatus(t.db, entryId, 'open');
	return { id, entryId };
}

describe('the report page', () => {
	it('redirects without a session', () => {
		for (const locals of [ANONYMOUS, { ...OWNER, level: 'pending' } as App.Locals]) {
			try {
				load('', locals);
				expect.unreachable();
			} catch (thrown) {
				expect(isRedirect(thrown) && thrown.location).toBe('/inloggen');
			}
		}
	});

	it('counts only live played matches, grades and entries', () => {
		const { id, entryId } = seed();
		const before = load().report;
		expect(before.total).toBe(1);

		match({ status: 'scheduled' });
		match({ status: 'cancelled' });
		const gone = match({ cardsGreen: 5, cardsYellow: 5, cardsRed: 5 });
		setGrade(t.db, gone, { source: 'self', score10: 1 });
		softDeleteMatch(t.db, gone);
		setGrade(t.db, id, { source: 'self', score10: 1 });
		softDeleteGrade(t.db, id, 'self');
		const after = load().report;
		expect(after.total).toBe(1);
		expect(after.cards).toEqual(before.cards);
		expect(after.grades).toEqual(before.grades);

		softDeleteFeedbackEntry(t.db, entryId);
		expect(load().report.points).toEqual([]);
		expect(load().report.summary!.counts).toEqual({ top: 0, tip: 0, remark: 0 });
	});

	it('takes the season, discipline, dates and sections from the Dutch address', () => {
		seed();
		const data = load(
			`?seizoen=${seasonId}&discipline=zaal&van=2026-09-01&tot=2026-09-30` +
				'&sectie=kaarten&sectie=cijfers&citaten=1&namen=1'
		);
		expect(data.filter).toEqual({
			season: seasonId,
			discipline: 'indoor',
			from: '2026-09-01',
			to: '2026-09-30'
		});
		expect(data.sections).toEqual(['grades', 'cards']);
		expect([data.quotes, data.names]).toEqual([true, true]);
		expect(data.report.total).toBe(0);
		expect(data.report.period).toBeUndefined();
	});

	it('ignores values it does not know', () => {
		seed();
		const data = load(
			'?seizoen=x&discipline=ijs&van=gisteren&tot=2026-13-45&sectie=alles&citaten=ja&namen=0'
		);
		expect(data.report.season).toBe('2026-2027');
		expect(data.report.total).toBe(1);
		expect(data.sections).toEqual(data.sectionKeys);
		expect([data.quotes, data.names, data.rangeError]).toEqual([false, false, false]);
		expect(data.filter.from).toBeUndefined();
	});

	it('says when the dates are reversed and drops both', () => {
		seed();
		const data = load('?van=2026-10-01&tot=2026-09-01');
		expect(data.rangeError).toBe(true);
		expect(data.report.total).toBe(1);
		expect(html('?van=2026-10-01&tot=2026-09-01')).toContain(nl.feedback.rangeError);
	});

	it('shows zero matches for a current season that is not stored yet', () => {
		t.sqlite.prepare('UPDATE season SET label = ?').run('2024-2025');
		const data = load();
		expect(data.report.season).toBe('2026-2027');
		expect(data.report.total).toBe(0);
		expect(data.seasons.map((season) => season.label)).toEqual(['2026-2027', '2024-2025']);
	});

	it('writes no quote or name into the page unless asked', () => {
		seed();
		const secret = [
			'QUOTE-coach',
			'TIP-collega',
			'Carla Coach',
			'Piet Collega',
			'Paul Partner',
			'Testteam'
		];
		const plain = html();
		for (const text of secret) expect(plain, text).not.toContain(text);
		expect(plain).toContain(nl.report.unofficial);
		expect(plain).toContain(nl.report.textLeftOut);
		// The script data SvelteKit sends along is this same object.
		for (const text of secret) expect(JSON.stringify(load()), text).not.toContain(text);

		const quoted = html('?citaten=1');
		expect(quoted).toContain('QUOTE-coach &lt;b>');
		expect(quoted).toContain('TIP-collega');
		expect(quoted).not.toContain('Carla Coach');
		expect(quoted).not.toContain('Piet Collega');

		const named = html('?citaten=1&namen=1');
		expect(named).toContain('Carla Coach');
		expect(named).toContain('Piet Collega');
		expect(named).not.toContain('Paul Partner');
		expect(named).not.toContain('Testteam');
	});

	it('lists a recorded tournament with its live matches and the days up to today', () => {
		const id = createTournament(
			{ db: t.db, userId: OWNER.user!.id, now: fakeClock('2026-09-01T10:00:00.000Z') },
			{
				name: 'Testtoernooi',
				season: seasonId,
				discipline: 'outdoor',
				scope: 'national',
				venue: null,
				competition: null
			}
		);
		updateMatch(t.db, match(), { tournamentId: id });
		const gone = match();
		updateMatch(t.db, gone, { tournamentId: id });
		softDeleteMatch(t.db, gone);
		// A planned day is not a tournament day yet; today is 25 December.
		for (const day of ['2026-09-13', '2027-01-09']) {
			rawInsert(t.sqlite, 'tournament_day', { tournament_id: id, day_date: day });
		}

		expect(load('?sectie=toernooien').report.tournaments).toMatchObject({
			rows: [{ name: 'Testtoernooi', count: 1, days: 2, score10: null }],
			days: 2,
			coverage: { tournament: { covered: 1, total: 1 } }
		});
		expect(html('?sectie=toernooien')).toContain('Testtoernooi');
	});

	it('leaves out sections that are not chosen', () => {
		seed();
		const page = html('?sectie=kaarten');
		expect(page).toContain('id="report-cards"');
		for (const key of ['period', 'matches', 'tournaments', 'grades', 'points', 'summary']) {
			expect(page, key).not.toContain(`id="report-${key}"`);
		}
	});

	it('prints every row of a long table', () => {
		for (let i = 0; i < 13; i += 1) {
			const competitionId = rawInsert(t.sqlite, 'competition', {
				name: `Competitie ${i + 1}x`,
				scope: 'national',
				season_id: seasonId
			});
			match({ competitionId });
		}
		const page = html('?sectie=wedstrijden');
		for (let i = 0; i < 13; i += 1) expect(page).toContain(`Competitie ${i + 1}x`);
	});

	it('states the period, the discipline and the count, with Dutch dates', () => {
		seed();
		const line = (search: string, period: string, discipline: string, count: number) => {
			const page = html(search);
			expect(page).toContain(fill(nl.report.period, { period }));
			expect(page).toContain(fill(nl.report.discipline, { discipline }));
			expect(page).toContain(fill(nl.report.total, { count }));
			// No ISO date in the text; the date fields and the address keep theirs.
			expect(page.replace(/<[^>]*>/g, ' ')).not.toMatch(/\d{4}-\d{2}-\d{2}/);
		};
		line('', nl.report.wholeSeason, nl.stats.all, 1);
		line(
			'?van=2026-09-01&tot=2026-09-30&discipline=veld',
			fill(nl.report.range, { from: '01-09-2026', to: '30-09-2026' }),
			nl.matches.disciplines.outdoor,
			1
		);
		line('?van=2026-10-01', fill(nl.report.since, { date: '01-10-2026' }), nl.stats.all, 0);
		line('?tot=2026-09-01', fill(nl.report.until, { date: '01-09-2026' }), nl.stats.all, 0);
	});

	it('says how many matches a number is based on and never prints missing data as 0', () => {
		const id = match({ cardsGreen: 1, cardsYellow: 0, cardsRed: 0 });
		setGrade(t.db, id, { source: 'self', score10: 7.5 });
		match();
		const page = html('?sectie=cijfers&sectie=kaarten');
		const based = (what: string) => fill(nl.report.basedOn, { what, covered: 1, total: 2 });
		expect(page).toContain(based(nl.report.fields.grades));
		expect(page).toContain(based(nl.report.fields.cards));
		expect(page).toContain('7,5');
		// One match now and none before: no change, and the previous season is not a zero.
		expect(page).toMatch(new RegExp(`>\\s*${nl.stats.none}\\s*</td>`));
		expect(page).toContain(nl.feedback.tooLittle);
		expect(page).not.toMatch(/>\s*0,0/);
	});

	it('says there are no data for a season without grades or cards', () => {
		match();
		const page = html('?sectie=cijfers&sectie=kaarten');
		expect(page.split(nl.stats.noData)).toHaveLength(3);
		expect(page).not.toContain('<table');
	});

	it('gives every bar of a chart the same value in a table', () => {
		const { id } = seed();
		setGrade(t.db, id, { source: 'self', score10: 8.5 });
		for (const [section, key] of [
			['cijfers', 'grades'],
			['kaarten', 'cards']
		]) {
			const page = html(`?sectie=${section}`);
			const bars = [...page.matchAll(/<span class="value[^"]*">([^<]*)<\/span>/g)].map((m) =>
				m[1].trim()
			);
			const cells = [...page.matchAll(/<(?:td|th)\b[^>]*>([^<]*)</g)].map((m) => m[1].trim());
			expect(bars.length, key).toBeGreaterThan(1);
			for (const text of bars) {
				expect(
					cells.some((cell) => cell === text || cell.startsWith(`${text} `)),
					`${key}: ${text}`
				).toBe(true);
			}
		}
	});
});
