// The match pages called the way SvelteKit calls them: the second owner check, refusals with the
// typed values, redirects and 404s. All names are fictional.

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
			expect(await call(load, { locals: ANONYMOUS })).toEqual({ redirect: '/login' });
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
			redirect: `/matches?saved=${first.id}`
		});
		expect(await call(newActions.default, { form: first })).toEqual({
			redirect: `/matches/${first.id}/edit?already=1`
		});
		const second = form({ then: 'new' });
		expect(await call(newActions.default, { form: second })).toEqual({
			redirect: `/matches/new?saved=${second.id}`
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
