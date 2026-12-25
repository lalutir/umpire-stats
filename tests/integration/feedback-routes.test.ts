// The feedback pages called the way SvelteKit calls them. Every name is fictional.

import { isHttpError, isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as homePage from '../../src/routes/(app)/+page.server';
import * as entryPage from '../../src/routes/(app)/feedback/[id]/+page.server';
import EntryView from '../../src/routes/(app)/feedback/[id]/+page.svelte';
import * as listPage from '../../src/routes/(app)/feedback/+page.server';
import ListView from '../../src/routes/(app)/feedback/+page.svelte';
import * as newPage from '../../src/routes/(app)/feedback/new/+page.server';
import NewView from '../../src/routes/(app)/feedback/new/+page.svelte';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { listFeedbackEntries } from '../../src/lib/server/db/feedback-entries';
import { createMatch, setGrade, setNote, softDeleteMatch } from '../../src/lib/server/db/matches';
import { nl } from '../../src/lib/i18n/nl';
import { ACTION } from '../../src/lib/urls';
import { uuidv7 } from '../../src/lib/uuid';
import { fakeClock, testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { createTestDb, rawInsert, type TestDb } from '../helpers/test-db';

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
	const now = fakeClock('2026-12-25T10:00:00.000Z');
	setAuthContext(createAuthContext({ db: t.db, config: testConfig(), now }));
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

/* eslint-disable @typescript-eslint/no-explicit-any */
async function call(
	handler: unknown,
	options: { path?: string; id?: string; form?: Record<string, string>; locals?: App.Locals } = {}
): Promise<any> {
	const { event } = fakeEvent({
		method: options.form ? 'POST' : 'GET',
		path: options.path ?? '/feedback',
		form: options.form,
		locals: options.locals ?? OWNER
	});
	try {
		return await (handler as (event: never) => unknown)({
			...event,
			params: { id: options.id }
		} as never);
	} catch (thrown) {
		if (isRedirect(thrown)) return { redirect: thrown.location };
		if (isHttpError(thrown)) return { status: thrown.status };
		throw thrown;
	}
}

/** What $app/state reads during a server render. */
const at = (path: string) =>
	new Map([['__request__', { page: { url: new URL(path, 'http://localhost') } }]]);

const create = (values: Record<string, string>, locals?: App.Locals) =>
	call(newPage.actions[ACTION.save], {
		locals,
		form: {
			id: uuidv7(),
			date: '2026-09-12',
			from: 'coach',
			fromName: '',
			type: 'tip',
			item: '',
			match: '',
			text: 'Tekst',
			...values
		}
	});

function seedMatch(date: string, status: 'played' | 'scheduled' = 'played') {
	const existing = t.sqlite.prepare('SELECT id FROM season').pluck().get() as string | undefined;
	const seasonId = existing ?? rawInsert(t.sqlite, 'season', { label: '2026-2027' });
	const { id } = createMatch(t.db, {
		seasonId,
		scope: 'national',
		source: 'manual',
		matchDate: date,
		status
	});
	setGrade(t.db, id, { source: 'coach', score10: 7 });
	setNote(t.db, id, { source: 'coach', body: 'Let op <b>\nje positie' });
	return id;
}

describe('a new entry', () => {
	it('gives Dutch errors per field and writes nothing', async () => {
		const result = await create({ date: '2026-02-30', from: '', type: 'x', text: '  ' });
		expect(result.status).toBe(400);
		expect(result.data.errors).toEqual({
			date: 'date',
			from: 'choice',
			type: 'choice',
			text: 'required'
		});
		const { body } = render(NewView, {
			props: { data: { id: uuidv7(), today: '', matches: [] }, form: result.data } as never
		});
		expect(body).toContain('Datum: vul een geldige datum in.');
		expect(body).toContain('id="text-error"');
		expect(listFeedbackEntries(t.db)).toEqual([]);
	});

	it('keeps a long text whole, with line breaks, and goes to the entry', async () => {
		const text = `${'a'.repeat(600)}\r\ntweede regel`;
		const result = await create({ text });
		const [entry] = listFeedbackEntries(t.db);
		expect(result.redirect).toBe(`/feedback/${entry.id}?klaar=aangemaakt`);
		expect(entry.text).toBe(`${'a'.repeat(600)}\ntweede regel`);
		expect(entry.fromName).toBeNull();
	});

	it('writes nothing for a second post, and says so when its values differ', async () => {
		const id = uuidv7();
		const saved = (await create({ id })).redirect;
		expect((await create({ id })).redirect).toBe(saved);
		expect((await create({ id, text: 'Andere tekst' })).redirect).toBe(
			`/feedback/${id}?klaar=ongewijzigd`
		);
		expect(listFeedbackEntries(t.db).map((entry) => entry.text)).toEqual(['Tekst']);
	});

	it('refuses a text over the limit and an anonymous post', async () => {
		expect((await create({ text: 'a'.repeat(4001) })).data.errors).toEqual({ text: 'too_long' });
		expect((await create({}, ANONYMOUS)).status).toBe(403);
		expect((await call(newPage.load, { locals: ANONYMOUS })).redirect).toBe('/inloggen');
		expect((await call(listPage.load, { locals: ANONYMOUS })).redirect).toBe('/inloggen');
		expect(listFeedbackEntries(t.db)).toEqual([]);
	});
});

describe('the entry page', () => {
	it('edits, changes the status, deletes and puts back, with history', async () => {
		await create({});
		const [{ id }] = listFeedbackEntries(t.db);
		const post = (action: string, form: Record<string, string>) =>
			call(entryPage.actions[action as keyof typeof entryPage.actions], { id, form });

		const values = { date: '2026-09-12', from: 'coach', type: 'tip', text: 'Anders' };
		expect((await post(ACTION.save, { ...values, revision: '1' })).redirect).toContain('klaar=');
		const stale = await post(ACTION.save, { ...values, text: 'Oud', revision: '1' });
		expect(stale.data.errors).toEqual({ _form: 'stale' });
		await post(ACTION.point, { status: 'in_progress' });
		expect((await call(homePage.load)).points).toEqual([
			{ id, text: 'Anders', status: 'in_progress' }
		]);
		await post(ACTION.delete, {});
		expect((await call(homePage.load)).points).toEqual([]);
		await post(ACTION.undelete, {});

		const data = await call(entryPage.load, { id });
		expect(data.history.map((entry: { reason: string }) => entry.reason)).toEqual(
			['restore', 'delete', 'edit', 'edit', 'create'].map(
				(reason) => nl.history.reasons[reason as keyof typeof nl.history.reasons]
			)
		);
		expect(data.history[2].changes).toEqual([{ label: 'Ontwikkelpunt', value: 'Mee bezig' }]);
		const { body } = render(EntryView, { props: { data, form: null } as never });
		expect(body).toContain('Anders');
	});

	it('answers 404 for an unknown entry', async () => {
		expect((await call(entryPage.load, { id: uuidv7() })).status).toBe(404);
		expect((await call(entryPage.load, { id: 'x' })).status).toBe(404);
	});
});

describe('the feedback page', () => {
	it('counts exactly the played, live matches and links each statement to them', async () => {
		const counted = ['2026-09-05', '2026-09-12', '2026-09-19'].map((date) => seedMatch(date));
		seedMatch('2026-09-26', 'scheduled');
		softDeleteMatch(t.db, seedMatch('2026-10-03'));
		await create({ type: 'top', text: 'Rustig <script>x</script>', match: counted[0] });

		const data = await call(listPage.load);
		expect(data.summary.matches).toEqual(counted);
		expect(data.summary.overall.current).toMatchObject({ value: 7, n: 3, matchIds: counted });
		expect(data.summary.coverage.notes).toEqual(counted);

		const { body } = render(ListView, { props: { data, form: null }, context: at('/feedback') });
		expect(body).toContain(nl.feedback.automatic);
		expect(body).toContain(nl.feedback.own);
		expect(body).toContain('7,0 (n=3)');
		expect(body).toContain('Rustig &lt;script>');
		expect(body).toContain('Let op &lt;b>\nje positie');
		for (const id of counted) expect(body).toContain(`href="/wedstrijden/${id}"`);
		expect(body.match(/href="\/wedstrijden\/[0-9a-f-]{36}"/g)!.length).toBeGreaterThan(3);
		const linked = new Set(
			[...body.matchAll(/href="\/wedstrijden\/([0-9a-f-]{36})"/g)].map((found) => found[1])
		);
		expect([...linked].sort()).toEqual([...counted].sort());
	});

	it('says there is too little data for a range with two matches', async () => {
		seedMatch('2026-09-05');
		seedMatch('2026-09-12');
		const data = await call(listPage.load, { path: '/feedback?van=2026-09-01&tot=2026-09-30' });
		expect(data.summary.overall.current).toMatchObject({ value: null, n: 2 });
		expect(data.previousLabel).toBe('02-08-2026 tot en met 31-08-2026');
		const { body } = render(ListView, { props: { data, form: null }, context: at('/feedback') });
		expect(body).toContain('Te weinig gegevens (n=2)');
	});

	it('refuses half a range and keeps the season', async () => {
		const data = await call(listPage.load, { path: '/feedback?van=2026-09-01' });
		expect(data.rangeError).toBe(true);
		expect(data.summary.period).toEqual({ kind: 'season', season: '2026-2027' });
	});

	it('shows deleted entries of every period and puts one back', async () => {
		await create({ date: '2019-03-01', text: 'Heel oud' });
		const [{ id }] = listFeedbackEntries(t.db);
		await call(entryPage.actions[ACTION.delete], { id, form: {} });
		expect((await call(listPage.load)).entries).toEqual([]);

		const data = await call(listPage.load, { path: '/feedback?verwijderd=1' });
		expect(data.entries.map((entry: { id: string }) => entry.id)).toEqual([id]);
		const { body } = render(ListView, { props: { data, form: null }, context: at('/feedback') });
		expect(body).toContain('Heel oud');

		const result = await call(listPage.actions[ACTION.undelete], { form: { id } });
		expect(result.redirect).toBe('/feedback?verwijderd=1&klaar=teruggezet');
		expect(listFeedbackEntries(t.db)).toHaveLength(1);
	});
});

describe('the optional item and match, and refusals', () => {
	it('saves the item and the match of a new entry', async () => {
		const match = seedMatch('2026-09-05');
		await create({ item: 'samenwerken', match, fromName: '  Test   Coach ' });
		expect(listFeedbackEntries(t.db)[0]).toMatchObject({
			item: 'samenwerken',
			matchId: match,
			fromName: 'Test Coach'
		});
	});

	it('shows the refusal of an unknown or deleted match next to the field', async () => {
		const gone = seedMatch('2026-09-05');
		softDeleteMatch(t.db, gone);
		for (const [match, code] of [
			[uuidv7(), 'match_unknown'],
			[gone, 'match_deleted'],
			['x', 'choice']
		]) {
			const result = await create({ match });
			expect(result.status).toBe(400);
			expect(result.data.errors).toEqual({ match: code });
			const { body } = render(NewView, {
				props: { data: { id: uuidv7(), today: '', matches: [] }, form: result.data } as never
			});
			expect(body).toContain('id="match-error"');
		}
		expect((await create({ item: 'algeheel_beeld' })).data.errors).toEqual({ item: 'choice' });
		expect(listFeedbackEntries(t.db)).toEqual([]);
	});

	it('refuses a point on a top, an unknown status and every anonymous write', async () => {
		await create({ type: 'top' });
		const [{ id }] = listFeedbackEntries(t.db);
		const post = (action: string, form: Record<string, string>, locals?: App.Locals) =>
			call(entryPage.actions[action as keyof typeof entryPage.actions], { id, form, locals });

		expect((await post(ACTION.point, { status: 'open' })).data.errors).toEqual({
			type: 'type_has_point'
		});
		expect((await post(ACTION.point, { status: 'later' })).status).toBe(400);
		for (const action of [ACTION.save, ACTION.point, ACTION.delete, ACTION.undelete]) {
			expect((await post(action, {}, ANONYMOUS)).status).toBe(403);
		}
		expect(
			(await call(listPage.actions[ACTION.undelete], { form: { id }, locals: ANONYMOUS })).status
		).toBe(403);
		expect(listFeedbackEntries(t.db)[0]).toMatchObject({ pointStatus: null, deletedAt: null });
	});

	it('leaves a deleted entry out of the summary and quotes a live one with its source and date', async () => {
		await create({ text: 'Blijft', fromName: 'Test Coach' });
		await create({ text: 'Weggegooid', date: '2026-09-13' });
		const gone = listFeedbackEntries(t.db).find((entry) => entry.text === 'Weggegooid')!;
		await call(entryPage.actions[ACTION.delete], { id: gone.id, form: {} });

		const data = await call(listPage.load);
		expect(data.summary.counts).toEqual({ top: 0, tip: 1, remark: 0 });
		const { body } = render(ListView, { props: { data, form: null }, context: at('/feedback') });
		expect(body).not.toContain('Weggegooid');
		expect(body).toContain('Blijft');
		expect(body).toContain('12-09-2026');
		expect(body).toContain('Scheidsrechterscoach: Test Coach');
	});
});
