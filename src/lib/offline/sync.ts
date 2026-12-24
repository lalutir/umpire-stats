// Sending the outbox to POST /api/outbox. One retry strategy: a failure that can pass (no
// connection, a server error, an answer that is not ours) is tried again with exponential backoff;
// a refusal waits for the owner; an expired session stops the run and keeps everything.

import { waiting, type OutboxRecord, type Store } from './outbox';

export const SYNC_PATH = '/api/outbox';
export const REQUEST_TIMEOUT_MS = 10_000;
export const FIRST_DELAY_MS = 2000;
export const MAX_DELAY_MS = 5 * 60_000;
/** The server read it and said no: trying again changes nothing. */
const REFUSALS = new Set([400, 403, 409, 413]);

export interface SyncDependencies {
	store: Store;
	fetch: (input: string, init: RequestInit) => Promise<Response>;
	/** Milliseconds since the epoch. */
	now: () => number;
	userId: string;
}

export interface SyncResult {
	/** Ids of the matches the server confirmed in this run. */
	synced: string[];
	loginNeeded: boolean;
}

export function backoff(attempts: number): number {
	return Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** (attempts - 1));
}

/** When the next automatic attempt is due, or null when nothing is waiting for one. */
export function nextAttempt(records: readonly OutboxRecord[]): number | null {
	const due = records.filter((r) => r.state === 'pending').map((r) => r.nextAttemptAt);
	return due.length ? Math.min(...due) : null;
}

type Outcome =
	| { kind: 'done' }
	| { kind: 'login' }
	| { kind: 'retry'; unanswered?: boolean }
	| { kind: 'refused'; errors?: Record<string, string>; code?: string };

async function send(deps: SyncDependencies, record: OutboxRecord): Promise<Outcome> {
	const { id, userId, mode, fields, touched } = record;
	let response: Response;
	try {
		response = await deps.fetch(SYNC_PATH, {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
			body: JSON.stringify({ id, userId, mode, fields, touched }),
			redirect: 'manual',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
		});
	} catch {
		return { kind: 'retry', unanswered: true };
	}
	if (response.status === 401) return { kind: 'login' };
	const body = (await response.json().catch(() => null)) as {
		ok?: unknown;
		errors?: Record<string, string>;
		code?: string;
	} | null;
	// A captive portal also answers 200: only our own answer counts.
	if (response.status === 200) return { kind: body?.ok === true ? 'done' : 'retry' };
	if (REFUSALS.has(response.status)) {
		return { kind: 'refused', errors: body?.errors, code: body?.code };
	}
	return { kind: 'retry' };
}

/** Sends what is due (everything pending with `force`), one record at a time. */
export async function syncOutbox(
	deps: SyncDependencies,
	options: { force?: boolean } = {}
): Promise<SyncResult> {
	const result: SyncResult = { synced: [], loginNeeded: false };
	for (const record of await waiting(deps.store, deps.userId)) {
		if (record.state !== 'pending') continue;
		if (!options.force && record.nextAttemptAt > deps.now()) continue;
		const outcome = await send(deps, record);
		if (outcome.kind === 'login') {
			result.loginNeeded = true;
			break;
		}
		await deps.store.update(record.id, (current) => {
			// Saved again while this one was on its way: the newer one still has to go.
			if (!current || current.version !== record.version) return undefined;
			if (outcome.kind === 'done') return null;
			if (outcome.kind === 'refused') {
				return { ...current, state: 'error', errors: outcome.errors, code: outcome.code };
			}
			const attempts = current.attempts + 1;
			return { ...current, attempts, nextAttemptAt: deps.now() + backoff(attempts) };
		});
		if (outcome.kind === 'done') result.synced.push(record.id);
		// No answer at all: the rest would each wait out the timeout too, while a save waits on this run.
		// They stay due, so the timer sends them shortly after.
		if (outcome.kind === 'retry' && outcome.unanswered) break;
	}
	return result;
}
