// The management pages called the way SvelteKit calls them: the second owner check, field errors
// with the typed values, redirects and the upgrade of an existing database. Names are fictional.

import { ACTION } from '../../src/lib/urls';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as competitionPage from '../../src/routes/(app)/competitions/[id]/+page.server';
import CompetitionView from '../../src/routes/(app)/competitions/[id]/+page.svelte';
import * as competitionsPage from '../../src/routes/(app)/competitions/+page.server';
import CompetitionsView from '../../src/routes/(app)/competitions/+page.svelte';
import * as seasonsPage from '../../src/routes/(app)/seasons/+page.server';
import SeasonsView from '../../src/routes/(app)/seasons/+page.svelte';
import * as teamsPage from '../../src/routes/(app)/teams/+page.server';
import * as venuesPage from '../../src/routes/(app)/venues/+page.server';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { migrateDatabase, openDatabase } from '../../src/lib/server/db/client';
import { createTeam } from '../../src/lib/server/import/entities';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { all } from '../helpers/manage';
import { createTestDb, MIGRATIONS_FOLDER, rawInsert, type TestDb } from '../helpers/test-db';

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

async function call(
	handler: unknown,
	options: { path?: string; id?: string; form?: Record<string, string>; locals?: App.Locals } = {}
) {
	const { event } = fakeEvent({
		method: options.form ? 'POST' : 'GET',
		path: options.path ?? '/seasons',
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

const count = (table: string) => all(t, `SELECT id FROM ${table}`).length;

describe('the management pages', () => {
	it('refuse anyone who is not the owner, and write nothing', async () => {
		for (const page of [seasonsPage, competitionsPage, competitionPage, teamsPage, venuesPage]) {
			expect(await call(page.load, { locals: ANONYMOUS })).toEqual({ redirect: '/inloggen' });
			for (const action of Object.values(page.actions)) {
				const result = await call(action, { locals: ANONYMOUS, form: {}, id: uuidv7() });
				expect(result).toMatchObject({
					status: 403,
					data: { errors: { _form: 'unauthorised' } }
				});
			}
		}
		expect(count('season') + count('competition') + count('audit_log')).toBe(0);
	});

	it('create a season and a competition, with Dutch errors next to the fields', async () => {
		const refused = (await call(seasonsPage.actions[ACTION.create], {
			form: { label: '2026', start: '', end: '' }
		})) as { status: number; data: never };
		expect(refused).toMatchObject({
			status: 400,
			data: { form: 'create', errors: { label: 'label' }, values: { label: '2026' } }
		});
		const empty = await call(seasonsPage.load);
		const html = render(SeasonsView, {
			props: { data: empty, form: refused.data } as never,
			context: at('/seasons')
		}).body;
		expect(html).toContain('Vul twee opeenvolgende jaren in');
		expect(html).toContain('aria-describedby="label-hint label-error"');

		expect(
			await call(seasonsPage.actions[ACTION.create], {
				form: { label: '2026-2027', start: '', end: '' }
			})
		).toEqual({ redirect: '/seizoenen?klaar=opgeslagen' });
		const season = all<{ id: string }>(t, 'SELECT id FROM season')[0].id;

		const wrong = (await call(competitionsPage.actions[ACTION.create], {
			form: { name: '', season, scope: 'national' }
		})) as { data: never };
		const list = await call(competitionsPage.load, { path: '/competitions' });
		expect(
			render(CompetitionsView, {
				props: { data: list, form: wrong.data } as never,
				context: at('/seasons')
			}).body
		).toContain('Vul dit veld in.');

		expect(
			await call(competitionsPage.actions[ACTION.create], {
				form: { name: 'Proefklasse', season, scope: 'national' }
			})
		).toEqual({ redirect: `/competities?seizoen=${season}&klaar=aangemaakt` });
		const id = all<{ id: string }>(t, 'SELECT id FROM competition')[0].id;
		const invalid = (await call(competitionPage.actions[ACTION.save], {
			id,
			form: { name: '', season, scope: 'international', level: 'Top' }
		})) as { status: number; data: never };
		expect(invalid).toMatchObject({
			status: 400,
			data: { errors: { name: 'required', scope: 'choice' } }
		});
		const edit = await call(competitionPage.load, { id, path: `/competitions/${id}` });
		const page = render(CompetitionView, {
			props: { data: edit, form: invalid.data } as never,
			context: at(`/competitions/${id}`)
		}).body;
		expect(page).toContain('Vul dit veld in.');
		expect(page).toContain('aria-invalid="true"');

		expect(
			await call(competitionPage.actions[ACTION.save], {
				id,
				form: { name: 'Proefklasse', season, scope: 'district', level: 'Top' }
			})
		).toEqual({ redirect: `/competities/${id}?klaar=opgeslagen` });
		expect(await call(competitionPage.actions[ACTION.archive], { id, form: {} })).toEqual({
			redirect: `/competities/${id}?klaar=gearchiveerd`
		});
		expect(await call(competitionPage.load, { id, path: `/competitions/${id}` })).toMatchObject({
			competition: { scope: 'district', level: 'Top', archived: true }
		});
		expect(await call(competitionPage.load, { id: uuidv7() })).toEqual({ status: 404 });
	});

	it('preview a merge, then confirm it', async () => {
		const now = '2026-09-14T10:00:00.000Z';
		const source = createTeam(t.db, 'Proef H1', now).id;
		const target = createTeam(t.db, 'HC Proef H1', now).id;
		const path = `/teams?source=${source}&target=${target}`;
		expect(await call(teamsPage.load, { path })).toMatchObject({
			preview: { count: 0 },
			problem: null
		});
		expect(
			await call(teamsPage.load, { path: `/teams?source=${source}&target=${source}` })
		).toMatchObject({ preview: null, problem: { field: 'target', code: 'same' } });
		expect(await call(teamsPage.load, { path: '/teams?source=&target=' })).toMatchObject({
			problem: { code: 'choice' }
		});
		expect(
			await call(teamsPage.actions[ACTION.merge], { form: { source, target, count: '3' } })
		).toMatchObject({ status: 400, data: { errors: { _form: 'count_changed' } } });
		expect(
			await call(teamsPage.actions[ACTION.merge], { form: { source, target, count: '0' } })
		).toEqual({
			redirect: '/teams?klaar=0'
		});
	});
});

describe('migration 0005 on a database with data', () => {
	it('keeps the rows and adds empty columns', () => {
		const dir = mkdtempSync(join(tmpdir(), 'knhb-upgrade-'));
		try {
			const older = join(dir, 'drizzle');
			cpSync(MIGRATIONS_FOLDER, older, { recursive: true });
			const journalPath = join(older, 'meta/_journal.json');
			const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
				entries: { idx: number }[];
			};
			journal.entries = journal.entries.filter((entry) => entry.idx < 5);
			writeFileSync(journalPath, JSON.stringify(journal));

			const db = openDatabase(join(dir, 'test.db'));
			try {
				migrateDatabase(db, older);
				const sqlite = db.$client;
				const season = rawInsert(sqlite, 'season', { label: '2026-2027' });
				rawInsert(sqlite, 'competition', {
					name: 'Proefklasse',
					scope: 'national',
					season_id: season
				});
				rawInsert(sqlite, 'team', { name: 'HC Proef H1' });
				rawInsert(sqlite, 'venue', { name: 'Sportpark Proef' });

				migrateDatabase(db, MIGRATIONS_FOLDER);

				expect(
					sqlite.prepare('SELECT name, level, class_group, archived_at FROM competition').all()
				).toEqual([{ name: 'Proefklasse', level: null, class_group: null, archived_at: null }]);
				expect(sqlite.prepare('SELECT name, merged_into_id FROM team').all()).toEqual([
					{ name: 'HC Proef H1', merged_into_id: null }
				]);
				expect(sqlite.prepare('SELECT count(*) AS n FROM venue').get()).toEqual({ n: 1 });
				expect(sqlite.pragma('foreign_key_check')).toEqual([]);
			} finally {
				db.$client.close();
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
