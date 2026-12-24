import { beforeEach, describe, expect, it, vi } from 'vitest';
import { discard, saveToOutbox, type Store } from '../../src/lib/offline/outbox';
import {
	backoff,
	FIRST_DELAY_MS,
	MAX_DELAY_MS,
	nextAttempt,
	syncOutbox
} from '../../src/lib/offline/sync';
import { uuidv7 } from '../../src/lib/uuid';
import { memoryStore } from '../helpers/outbox';

const NOW = 1_000_000;
const id = uuidv7();

let store: Store;
let fetch: ReturnType<typeof vi.fn>;

const answer = (status: number, body: unknown = { ok: true }) =>
	new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

const save = (matchId = id, userId = 'owner') =>
	saveToOutbox(store, {
		userId,
		mode: 'new',
		fields: { id: matchId, notes: 'x' },
		shown: {},
		label: 'x',
		now: '2026-09-12T15:00:00.000Z'
	});

const run = (force = false, now = NOW) =>
	syncOutbox({ store, fetch: fetch as never, now: () => now, userId: 'owner' }, { force });

beforeEach(() => {
	store = memoryStore();
	fetch = vi.fn(async () => answer(200));
});

describe('syncOutbox', () => {
	it('sends a record as the protected API expects and removes it once confirmed', async () => {
		await save();
		expect(await run()).toEqual({ synced: [id], loginNeeded: false });
		expect(await store.all()).toEqual([]);
		const [path, init] = fetch.mock.calls[0];
		expect(path).toBe('/api/outbox');
		expect(init).toMatchObject({
			method: 'POST',
			redirect: 'manual',
			headers: { 'x-requested-with': 'fetch', 'content-type': 'application/json' }
		});
		expect(JSON.parse(init.body)).toEqual({
			id,
			userId: 'owner',
			mode: 'new',
			fields: { id, notes: 'x' },
			touched: ['notes']
		});
	});

	it.each([
		['no connection', () => Promise.reject(new TypeError('offline'))],
		['a server error', async () => answer(503)],
		['too many requests', async () => answer(429)],
		['a redirect', async () => answer(200, '<html>portal</html>')],
		['a 200 that is not ours', async () => answer(200, { welcome: true })]
	])('backs off after %s and keeps the record', async (_name, respond) => {
		await save();
		fetch.mockImplementation(respond);
		await run();
		expect(await store.get(id)).toMatchObject({
			state: 'pending',
			attempts: 1,
			nextAttemptAt: NOW + FIRST_DELAY_MS
		});
		// Not due yet: nothing is sent; forced (back online, the button) it is.
		await run(false, NOW + 1);
		expect(fetch).toHaveBeenCalledTimes(1);
		await run(true, NOW + 1);
		expect(await store.get(id)).toMatchObject({ attempts: 2 });
	});

	it('doubles the delay up to five minutes', () => {
		expect([1, 2, 3].map(backoff)).toEqual([2000, 4000, 8000]);
		expect(backoff(20)).toBe(MAX_DELAY_MS);
	});

	it.each([
		[400, { errors: { date: 'date_required' } }],
		[409, { code: 'deleted' }],
		[403, 'Forbidden'],
		[413, 'Too large']
	])('does not repeat a refusal (%i)', async (status, body) => {
		await save();
		fetch.mockResolvedValue(answer(status, body));
		await run();
		const record = await store.get(id);
		expect(record).toMatchObject({ state: 'error', ...(typeof body === 'object' ? body : {}) });
		await run(true);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(nextAttempt([record!])).toBeNull();
	});

	it('stops a run when a request gets no answer, and sends the others on the next one', async () => {
		await save();
		const other = uuidv7();
		await save(other);
		fetch.mockRejectedValueOnce(new TypeError('offline'));
		await run(true);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(await store.get(other)).toMatchObject({ attempts: 0, nextAttemptAt: 0 });
		expect(await run()).toEqual({ synced: [other], loginNeeded: false });
	});

	it('stops at an expired session and keeps everything as it was', async () => {
		await save();
		await save(uuidv7());
		fetch.mockResolvedValue(answer(401, 'Unauthorized'));
		expect(await run()).toEqual({ synced: [], loginNeeded: true });
		expect(fetch).toHaveBeenCalledTimes(1);
		expect((await store.all()).map((r) => [r.state, r.attempts])).toEqual([
			['pending', 0],
			['pending', 0]
		]);
	});

	it('keeps a record that was saved again while it was on its way', async () => {
		await save();
		fetch.mockImplementationOnce(async () => {
			await save();
			return answer(200);
		});
		expect(await run()).toEqual({ synced: [id], loginNeeded: false });
		expect(await store.get(id)).toMatchObject({ version: 2, state: 'pending' });
	});

	it("never sends another account's or a discarded record", async () => {
		await save(id, 'somebody-else');
		const gone = uuidv7();
		await save(gone);
		await discard(store, gone, 'now');
		await run(true);
		expect(fetch).not.toHaveBeenCalled();
		expect(await store.all()).toHaveLength(2);
	});
});
