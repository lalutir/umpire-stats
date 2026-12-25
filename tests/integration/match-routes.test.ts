// The match pages called the way SvelteKit calls them: the second owner check, refusals with the
// typed values, redirects and 404s. All names are fictional.

import { ACTION } from '../../src/lib/urls';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	actions as newActions,
	load as newLoad
} from '../../src/routes/(app)/matches/new/+page.server';
import {
	actions as editActions,
	load as editLoad
} from '../../src/routes/(app)/matches/[id]/edit/+page.server';
import { load as listLoad } from '../../src/routes/(app)/matches/+page.server';
import {
	actions as detailActions,
	load as detailLoad
} from '../../src/routes/(app)/matches/[id]/+page.server';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { softDeleteMatch } from '../../src/lib/server/db/matches';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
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
const ANONYMOUS: App.Locals = { level: 'anonymous', user: null, session: null };

type Handler = (event: never) => unknown;

/** Calls a load or an action; returns what it returns, or what it throws. */
async function call(
	handler: unknown,
	options: {
		path?: string;
		id?: string;
		form?: Record<string, string>;
		locals?: App.Locals;
	} = {}
) {
	const { event } = fakeEvent({
		method: options.form ? 'POST' : 'GET',
		path: options.path ?? '/matches/new',
		form: options.form,
		locals: options.locals ?? OWNER
	});
	try {
		return await (handler as Handler)({ ...event, params: { id: options.id } } as never);
	} catch (thrown) {
		if (isRedirect(thrown)) return { redirect: thrown.location };
		if (isHttpError(thrown)) return { status: thrown.status };
		throw thrown;
	}
}

const form = (values: Record<string, string> = {}) => ({
	id: uuidv7(),
	scope: 'national',
	date: '2026-09-12',
	status: 'played',
	discipline: '',
	then: 'list',
	...values
});
const matches = () => (t.sqlite.prepare('SELECT count(*) n FROM match').get() as { n: number }).n;

describe('the match routes', () => {
	it('refuse anyone who is not the owner', async () => {
		for (const load of [newLoad, editLoad, listLoad]) {
			expect(await call(load, { locals: ANONYMOUS })).toEqual({ redirect: '/inloggen' });
		}
		for (const actions of [newActions, editActions]) {
			const result = await call(actions.default, { form: form(), locals: ANONYMOUS });
			expect(result).toMatchObject({ status: 403 });
		}
		expect(matches()).toBe(0);
	});

	it('answer an invalid post with 400, the typed values and the errors, writing nothing', async () => {
		const result = await call(newActions.default, {
			form: form({ partner: 'Test Partner', cardsRed: '99' })
		});
		expect(result).toMatchObject({
			status: 400,
			data: { values: { partner: 'Test Partner' }, errors: { cardsRed: 'number' } }
		});
		expect(matches()).toBe(0);
		expect(t.sqlite.prepare('SELECT count(*) n FROM person').get()).toEqual({ n: 0 });
	});

	it('redirect after save, save and add another, and a repeated post', async () => {
		const first = form();
		expect(await call(newActions.default, { form: first })).toEqual({
			redirect: `/wedstrijden?opgeslagen=${first.id}`
		});
		expect(await call(newActions.default, { form: first })).toEqual({
			redirect: `/wedstrijden/${first.id}/bewerken?bestaat=1`
		});
		const second = form({ then: 'new' });
		expect(await call(newActions.default, { form: second })).toEqual({
			redirect: `/wedstrijden/nieuw?opgeslagen=${second.id}`
		});
		expect(matches()).toBe(2);
	});

	it('are 404 for an unknown, malformed or deleted match', async () => {
		const values = form();
		await call(newActions.default, { form: values });
		softDeleteMatch(t.db, values.id);
		for (const id of [uuidv7(), 'nope', values.id]) {
			expect(await call(editLoad, { id })).toEqual({ status: 404 });
			expect(await call(editActions.default, { id, form: values })).toEqual({ status: 404 });
		}
	});
});

describe('the match list page', () => {
	it('reads filters from the address, ignores nonsense and shows deleted only on request', async () => {
		const values = form();
		await call(newActions.default, { form: values });
		const load = async (search: string) =>
			(await call(listLoad, { path: `/matches${search}` })) as {
				matches: Array<{ id: string }>;
				saved: string | null;
			};
		expect((await load('?status=played&season=junk&sort=fee&saved=x')).matches).toMatchObject([
			{ id: values.id }
		]);
		expect((await load('?saved=x')).saved).toBeNull();
		expect((await load('?status=cancelled')).matches).toEqual([]);
		softDeleteMatch(t.db, values.id);
		expect((await load('')).matches).toEqual([]);
		expect((await load('?deleted=1')).matches).toMatchObject([{ id: values.id }]);
	});
});

const revisions = () =>
	t.sqlite
		.prepare('SELECT reason FROM match_revision ORDER BY revision_no')
		.all()
		.map((row) => (row as { reason: string }).reason);

describe('the match detail page', () => {
	const create = async (extra: Record<string, string> = {}) => {
		const values = form(extra);
		await call(newActions.default, { form: values });
		return values.id;
	};
	const post = (action: 'delete' | 'undelete' | 'restore', id: string, values = {}) =>
		call(detailActions[ACTION[action]], { id, form: values });

	it('refuses anyone who is not the owner, and writes nothing', async () => {
		const id = await create();
		expect(await call(detailLoad, { id, locals: ANONYMOUS })).toEqual({ redirect: '/inloggen' });
		for (const action of Object.values(detailActions)) {
			const result = await call(action, { id, form: {}, locals: ANONYMOUS });
			expect(result).toMatchObject({ status: 403 });
		}
		expect(revisions()).toEqual(['create']);
	});

	it('deletes and puts back with revisions, and shows a deleted match', async () => {
		const id = await create({ homeTeam: 'HC Route H1' });
		expect(await post('delete', id)).toEqual({ redirect: `/wedstrijden/${id}?klaar=verwijderd` });
		expect(await call(detailLoad, { id })).toMatchObject({
			deleted: true,
			title: 'HC Route H1 – ?',
			latest: 2
		});
		expect(await call(editLoad, { id })).toEqual({ status: 404 });
		expect(await post('restore', id, { revision: '1', latest: '2' })).toMatchObject({
			status: 409,
			data: { problem: 'deleted' }
		});
		expect(await post('undelete', id)).toEqual({ redirect: `/wedstrijden/${id}?klaar=teruggezet` });
		expect(revisions()).toEqual(['create', 'delete', 'restore']);
		expect(matches()).toBe(1);
	});

	it('restores a version, and refuses a stale or malformed request', async () => {
		const id = await create({ notes: 'Eerste' });
		await call(editActions.default, {
			id,
			form: { ...form({ notes: 'Tweede' }), id, revision: '1' }
		});
		expect(await post('restore', id, { revision: '1', latest: '1' })).toMatchObject({
			status: 409,
			data: { problem: 'stale' }
		});
		for (const values of [{}, { revision: 'x', latest: '2' }, { revision: '9', latest: '2' }]) {
			expect(await post('restore', id, values)).toMatchObject({
				status: 400,
				data: { problem: 'invalid' }
			});
		}
		expect(await post('restore', id, { revision: '1', latest: '2' })).toEqual({
			redirect: `/wedstrijden/${id}?klaar=hersteld`
		});
		expect(t.sqlite.prepare('SELECT notes FROM match').get()).toEqual({ notes: 'Eerste' });
		expect(await post('restore', id, { revision: '3', latest: '3' })).toEqual({
			redirect: `/wedstrijden/${id}?klaar=ongewijzigd`
		});
		expect(revisions()).toEqual(['create', 'edit', 'restore']);
	});

	it('shows every version with its number, local time and reason', async () => {
		const id = await create({ notes: 'Eerste' });
		const result = (await call(detailLoad, { id })) as {
			history: Array<{ revisionNo: number; at: string; reason: string }>;
			done: string | null;
		};
		expect(result.history).toMatchObject([{ revisionNo: 1, reason: 'Aangemaakt' }]);
		expect(result.history[0].at).toMatch(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);
		expect(result.done).toBeNull();
		expect(await call(detailLoad, { id, path: `/matches/${id}?done=toString` })).toMatchObject({
			done: null
		});
	});

	it('shows the tournament grade of an international match, not a grade per match', async () => {
		const id = await create({
			scope: 'international',
			tournament: 'Test Cup',
			tournamentGrade: '7,4'
		});
		expect(await call(detailLoad, { id })).toMatchObject({
			tournamentGrade: '7,4',
			grades: [],
			overall: null
		});
	});

	it('is 404 for an unknown or malformed id', async () => {
		for (const id of [uuidv7(), 'nope']) {
			expect(await call(detailLoad, { id })).toEqual({ status: 404 });
			expect(await post('delete', id)).toEqual({ status: 404 });
			expect(await post('restore', id, { revision: '1', latest: '1' })).toEqual({ status: 404 });
		}
	});
});
