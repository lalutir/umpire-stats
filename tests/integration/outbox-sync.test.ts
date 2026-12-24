// POST /api/outbox on a real migrated database, behind the real guard. All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { createHandle } from '../../src/lib/server/auth/handle';
import { softDeleteMatch, updateMatch } from '../../src/lib/server/db/matches';
import { loadForEdit } from '../../src/lib/server/matches/form-data';
import { applyOutbox, type OutboxPost } from '../../src/lib/server/matches/sync';
import { POST } from '../../src/routes/api/outbox/+server';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent, fakeResolve, ORIGIN } from '../helpers/event';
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

const context = { now: '2026-09-12T15:00:00.000Z', userId: 'owner' };

const NEW_FIELDS = {
	scope: 'national',
	date: '2026-09-12',
	status: 'played',
	homeTeam: 'HC Proefveld H1',
	awayTeam: 'HC Testduin H1',
	partner: 'Zoë Voorbeeld',
	competition: 'Proefklasse',
	cardsGreen: '1',
	cardsYellow: '0',
	cardsRed: '0',
	then: 'list',
	'grade.self.item.wedstrijdmanagement': '3',
	'grade.self.item.toepassing_spelregels': '4',
	'grade.self.item.persoonlijkheid': '4',
	'grade.self.item.samenwerken': '5'
};

function post(id: string, changes: Partial<OutboxPost> = {}): OutboxPost {
	const fields = { ...NEW_FIELDS, id } as OutboxPost['fields'];
	return {
		id,
		userId: 'owner',
		mode: 'new',
		fields,
		touched: Object.keys(fields) as OutboxPost['touched'],
		...changes
	};
}

/** An edit of some fields, as the form sends it: everything it holds, and what was touched. */
function editPost(id: string, changes: Record<string, string>): OutboxPost {
	const fields = { ...loadForEdit(t.db, id)!.values, ...changes };
	return post(id, {
		mode: 'edit',
		fields: fields as OutboxPost['fields'],
		touched: Object.keys(changes) as OutboxPost['touched']
	});
}

const apply = (record: OutboxPost) => applyOutbox(t.db, record, context);
const rows = (table: string) => t.sqlite.prepare(`SELECT * FROM ${table}`).all() as never[];
const counts = () =>
	['match', 'match_grade', 'match_revision', 'person', 'team', 'competition'].map(
		(table) => rows(table).length
	);
const row = (id: string) =>
	t.sqlite.prepare('SELECT * FROM match WHERE id = ?').get(id) as Record<string, unknown>;

describe('applyOutbox', () => {
	it('creates the match under the device id, with a revision', () => {
		const id = uuidv7();
		expect(apply(post(id))).toEqual({ status: 200, body: { ok: true } });
		expect(row(id)).toMatchObject({ source: 'manual', cards_green: 1, status: 'played' });
		expect(rows('match_grade')).toMatchObject([{ source: 'self', score_10: 8 }]);
	});

	it('writes nothing when the same record arrives again (a lost answer)', () => {
		const id = uuidv7();
		apply(post(id));
		const before = counts();
		expect(apply(post(id))).toEqual({ status: 200, body: { ok: true } });
		expect(counts()).toEqual(before);
	});

	it('applies a later save of a record whose first delivery got lost', () => {
		const id = uuidv7();
		apply(post(id));
		const later = post(id);
		later.fields.notes = 'Na afloop';
		later.touched.push('notes');
		expect(apply(later).status).toBe(200);
		expect(row(id).notes).toBe('Na afloop');
		expect(rows('match')).toHaveLength(1);
	});

	it('changes only the touched fields, keeping what changed on the server meanwhile', () => {
		const id = uuidv7();
		apply(post(id));
		const queued = editPost(id, { notes: 'Offline getypt' });
		updateMatch(t.db, id, { cardsYellow: 2 }, { now: () => context.now });
		const revisions = rows('match_revision').length;
		expect(apply(queued).status).toBe(200);
		expect(row(id)).toMatchObject({ notes: 'Offline getypt', cards_yellow: 2 });
		expect(rows('match_revision')).toHaveLength(revisions + 1);
		apply(queued);
		expect(rows('match_revision')).toHaveLength(revisions + 1);
	});

	it('takes a grade as a whole', () => {
		const id = uuidv7();
		apply(post(id));
		expect(apply(editPost(id, { 'grade.partner.score': '7,5' })).status).toBe(200);
		expect(rows('match_grade')).toMatchObject([
			{ source: 'self', score_10: 8 },
			{ source: 'partner', score_10: 7.5 }
		]);
	});

	it('leaves a tournament grade alone unless it was typed', () => {
		const id = uuidv7();
		const record = post(id);
		Object.assign(record.fields, {
			scope: 'international',
			tournament: 'Proeftoernooi',
			homeCountry: 'Testland',
			awayCountry: 'Proefland',
			tournamentGrade: '8'
		});
		record.touched = Object.keys(record.fields) as OutboxPost['touched'];
		expect(apply(record)).toEqual({ status: 200, body: { ok: true } });
		expect(rows('tournament_grade')).toMatchObject([{ score_10: 8 }]);

		const untouched = editPost(id, { notes: 'Later' });
		untouched.fields.tournamentGrade = '6';
		expect(apply(untouched).status).toBe(200);
		expect(rows('tournament_grade')).toMatchObject([{ score_10: 8 }]);

		expect(apply(editPost(id, { tournamentGrade: '9' })).status).toBe(200);
		// The replaced grade is kept as a deleted row.
		expect(rows('tournament_grade')).toMatchObject([
			{ score_10: 8, deleted_at: context.now },
			{ score_10: 9, deleted_at: null }
		]);
	});

	it('refuses a deleted match and leaves it deleted', () => {
		const id = uuidv7();
		apply(post(id));
		const queued = editPost(id, { notes: 'Te laat' });
		softDeleteMatch(t.db, id, { now: () => context.now });
		expect(apply(queued)).toEqual({ status: 409, body: { code: 'deleted' } });
		expect(row(id).deleted_at).not.toBeNull();
		expect(row(id).notes).toBeNull();
	});

	it('refuses an edit of a match it does not have, and another account', () => {
		expect(apply(post(uuidv7(), { mode: 'edit' }))).toEqual({
			status: 409,
			body: { code: 'missing' }
		});
		expect(apply(post(uuidv7(), { userId: 'somebody-else' }))).toEqual({
			status: 409,
			body: { code: 'user' }
		});
		expect(rows('match')).toEqual([]);
	});

	it('answers with error codes by field and writes nothing', () => {
		const record = post(uuidv7());
		record.fields.date = '';
		expect(apply(record)).toEqual({
			status: 400,
			body: { errors: { date: 'date_required' } }
		});
		expect(rows('match')).toEqual([]);
	});
});

describe('POST /api/outbox behind the guard', () => {
	const owner: App.Locals = {
		level: 'full',
		user: { id: 'owner', email: 'owner@example.test', totpEnabled: true },
		session: null
	};

	async function call(body: string) {
		const { event } = fakeEvent({ method: 'POST', path: '/api/outbox', locals: owner });
		const request = new Request(`${ORIGIN}/api/outbox`, { method: 'POST', body });
		return (await POST({ ...event, request } as never)) as Response;
	}

	it('stores a valid record', async () => {
		const response = await call(JSON.stringify(post(uuidv7())));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(rows('match')).toHaveLength(1);
	});

	it.each([
		['not JSON', 'x=1'],
		['an unknown field', JSON.stringify({ ...post(uuidv7()), fields: { source: 'x' } })],
		['a bad id', JSON.stringify(post('not-a-uuid'))],
		['a touched field without a value', JSON.stringify(post(uuidv7(), { fields: {} }))]
	])('refuses %s', async (_name, body) => {
		expect((await call(body)).status).toBe(400);
		expect(rows('match')).toEqual([]);
	});

	// the handler's own check, should the guard ever let such a request through
	it('itself refuses a request without an owner, in Dutch', async () => {
		const { event } = fakeEvent({ method: 'POST', path: '/api/outbox' });
		const response = (await POST(event as never)) as Response;
		expect(response.status).toBe(401);
		expect(response.headers.get('content-language')).toBe('nl');
		expect(await response.text()).toBe(nl.error.responses.unauthorized);
		expect(rows('match')).toEqual([]);
	});

	it.each([
		['no session', {}, 401],
		['no Origin', { 'x-requested-with': 'fetch' }, 401],
		['another origin', { origin: 'https://evil.example', 'x-requested-with': 'fetch' }, 403]
	])('never reaches the handler with %s', async (_name, headers, status) => {
		const resolve = fakeResolve();
		const handle = createHandle(() => {
			throw new Error('no session to look up');
		});
		const { event } = fakeEvent({ method: 'POST', path: '/api/outbox', headers });
		const response = await handle({ event, resolve });
		expect(response.status).toBe(status);
		expect(resolve).not.toHaveBeenCalled();
	});
});
