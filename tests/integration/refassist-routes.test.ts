// The RefAssist import and cup split pages, called the way SvelteKit calls them. Names are
// fictional.

import { ACTION } from '../../src/lib/urls';
import { isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	actions as splitActions,
	load as splitLoad
} from '../../src/routes/(app)/competitions/split/+page.server';
import {
	actions as uploadActions,
	load as uploadLoad
} from '../../src/routes/(app)/import/refassist/+page.server';
import {
	actions as runActions,
	load as runLoad
} from '../../src/routes/(app)/import/refassist/[runId]/+page.server';
import RunPage from '../../src/routes/(app)/import/refassist/[runId]/+page.svelte';
import { nl } from '../../src/lib/i18n/nl';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { createMatch } from '../../src/lib/server/db/matches';
import {
	createPerson,
	findOrCreateCompetition,
	findOrCreateSeason
} from '../../src/lib/server/import/entities';
import { MAX_REFASSIST_BYTES } from '../../src/lib/server/import/limits';
import { seedUser, testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { createRefassistEnv } from '../helpers/refassist-env';
import { matchCardHtml, refassistPage } from '../helpers/refassist-page';

let env: ReturnType<typeof createRefassistEnv>;
let owner: App.Locals;
beforeEach(async () => {
	env = createRefassistEnv();
	const auth = createAuthContext({ db: env.t.db, config: testConfig(), now: env.ctx.now });
	setAuthContext(auth);
	const seeded = await seedUser(auth);
	owner = {
		level: 'full',
		user: { id: seeded.user.id, email: seeded.email, totpEnabled: true },
		session: null
	};
});
afterEach(() => {
	setAuthContext(undefined);
	vi.restoreAllMocks();
	env.t.close();
});

const ANONYMOUS: App.Locals = { level: 'anonymous', user: null, session: null };

type Handler = (event: never) => unknown;
interface Result {
	redirect?: string;
	status?: number;
	data?: Record<string, unknown>;
}

async function call(
	handler: unknown,
	options: {
		path: string;
		locals?: App.Locals;
		params?: Record<string, string>;
		fields?: Array<[string, string | File]>;
		headers?: Record<string, string>;
	}
): Promise<Result> {
	const { event } = fakeEvent({
		method: options.fields ? 'POST' : 'GET',
		path: options.path,
		locals: options.locals ?? owner,
		headers: options.headers
	});
	const body = new FormData();
	for (const [name, value] of options.fields ?? []) body.append(name, value);
	const request = options.fields
		? new Request(event.url, { method: 'POST', headers: options.headers, body })
		: event.request;
	try {
		const result = await (handler as Handler)({
			...event,
			request,
			params: options.params ?? {}
		} as never);
		const failure = result as { status?: number; data?: Record<string, unknown> } | undefined;
		return failure?.status ? failure : { data: result as Record<string, unknown> };
	} catch (cause) {
		if (isRedirect(cause)) return { redirect: cause.location, status: cause.status };
		throw cause;
	}
}

const upload = (content: string, name = 'page.htm', headers?: Record<string, string>) =>
	call(uploadActions[ACTION.upload], {
		path: '/import/refassist',
		fields: [['file', new File([content], name)]],
		headers
	});
const page = () => refassistPage(matchCardHtml());

describe('upload', () => {
	it.each([
		['a page without cards', '<html><body>Inloggen</body></html>', 'a.htm', 'no_cards'],
		['a file that is not a page', 'just text', 'a.htm', 'not_html'],
		['another file type', '<html></html>', 'a.pdf', 'not_html']
	] as const)('refuses %s and writes nothing', async (_what, content, name, code) => {
		const result = await upload(content, name);
		expect(result.status).toBe(400);
		expect(result.data?.message).toBe(nl.importRefassist.errors[code]);
		expect(env.count('import_run')).toBe(0);
	});

	it('refuses a file over 2 MB, also by its declared length', async () => {
		const big = `<html>${' '.repeat(MAX_REFASSIST_BYTES)}</html>`;
		expect((await upload(big)).status).toBe(400);
		const declared = await upload(page(), 'a.htm', {
			'content-length': String(MAX_REFASSIST_BYTES * 2)
		});
		expect(declared.status).toBe(400);
		expect(env.count('import_run')).toBe(0);
	});

	it('refuses someone who is not logged in', async () => {
		const result = await call(uploadActions[ACTION.upload], {
			path: '/import/refassist',
			locals: ANONYMOUS,
			fields: [['file', new File([page()], 'a.htm')]]
		});
		expect(result.status).toBe(403);
		await expect(
			call(uploadLoad, { path: '/import/refassist', locals: ANONYMOUS })
		).resolves.toMatchObject({ redirect: '/inloggen' });
	});
});

describe('run page', () => {
	it('previews, confirms once and refuses a second confirmation', async () => {
		const target = (await upload(page())).redirect!;
		const runId = target.split('/').at(-1)!;
		const route = { path: target, params: { runId } };

		const preview = await call(runLoad, route);
		expect(preview.data).toMatchObject({ previewing: true, totals: { created: 1 } });
		expect(env.count('match')).toBe(0);

		const first = await call(runActions[ACTION.confirm], { ...route, fields: [] });
		expect(first.redirect).toBe(target);
		expect(env.count('match')).toBe(1);
		expect((await call(runActions[ACTION.confirm], { ...route, fields: [] })).status).toBe(409);

		const done = await call(runLoad, route);
		expect(done.data).toMatchObject({ previewing: false, rows: [{ status: 'created' }] });
		expect((await call(runActions[ACTION.undo], { ...route, fields: [] })).data).toEqual({
			undone: 1
		});
	});
});

describe('run page, Excel candidates only', () => {
	it('gives the preselected new-match radio no value, so it is not read as a choice', async () => {
		const now = '2026-09-14T10:00:00.000Z';
		createMatch(env.t.db, {
			seasonId: findOrCreateSeason(env.t.db, '2026-2027', now),
			scope: 'national',
			partnerId: createPerson(env.t.db, 'x. Voorbeeld', now).id,
			seqInSeason: 1,
			source: 'excel'
		});
		const target = (await upload(page())).redirect!;
		const runId = target.split('/').at(-1)!;
		const { data } = await call(runLoad, { path: target, params: { runId } });
		const { body } = render(RunPage, { props: { data, form: null } as never });
		const radios = body.match(/<input[^>]*type="radio"[^>]*name="link\.[^>]*>/g) ?? [];
		expect(radios).toHaveLength(2);
		expect(radios[0]).toContain('value=""');
		expect(radios[0]).toContain('checked');
	});
});

describe('cup split page', () => {
	it('needs the owner and refuses an empty choice', async () => {
		const path = '/competitions/split';
		await expect(call(splitLoad, { path, locals: ANONYMOUS })).resolves.toMatchObject({
			redirect: '/inloggen'
		});
		expect((await call(splitLoad, { path })).data).toEqual({ groups: [], done: null });
		const empty = await call(splitActions[ACTION.apply], { path, fields: [] });
		expect(empty).toMatchObject({ status: 400, data: { error: 'nothing' } });
	});
});

describe('cup split page, a move', () => {
	it('moves nothing for a stale count, then moves the group on request', async () => {
		const path = '/competitions/split';
		const now = '2026-09-14T10:00:00.000Z';
		const seasonId = findOrCreateSeason(env.t.db, '2026-2027', now);
		const competitionId = findOrCreateCompetition(
			env.t.db,
			'Heren - Silver Cup Heren Ronde 4',
			seasonId,
			now
		);
		createMatch(env.t.db, { seasonId, scope: 'national', competitionId, source: 'refassist_pdf' });
		const fields = (count: string): Array<[string, string]> => [
			['group', competitionId],
			[`name.${competitionId}`, 'Silver Cup Heren'],
			[`round.${competitionId}`, 'Ronde 4'],
			[`count.${competitionId}`, count]
		];

		const stale = await call(splitActions[ACTION.apply], { path, fields: fields('2') });
		expect(stale).toMatchObject({ status: 409, data: { error: 'countChanged' } });
		expect(env.count('match_revision')).toBe(1);

		const moved = await call(splitActions[ACTION.apply], { path, fields: fields('1') });
		expect(moved.redirect).toBe('/competities/splitsen?klaar=1');
		expect(env.rows('SELECT round FROM match')).toEqual([{ round: 'Ronde 4' }]);
	});
});
