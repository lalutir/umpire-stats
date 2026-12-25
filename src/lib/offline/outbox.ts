// The outbox: matches saved on this device that the server has not confirmed yet, one record per
// match, keyed by the match's client-made UUID. A record is removed only after the server accepted
// it; "removing from this device" sets discardedAt and keeps it. Pure logic over a small Store,
// plus the IndexedDB adapter. Relative imports only; no server code.

import { isUuidV7 } from '../uuid';

export interface OutboxRecord {
	id: string;
	/** The account that saved it: only that account's session sends it. */
	userId: string;
	mode: 'new' | 'edit';
	/** The form's values by field name. */
	fields: Record<string, string>;
	/** The fields the owner filled in or changed: the only ones applied to a stored match. */
	touched: string[];
	/** What the status list calls it. */
	label: string;
	/** Goes up with every save, so an answer for an older one does not remove a newer one. */
	version: number;
	attempts: number;
	/** Milliseconds since the epoch; 0 is "now". */
	nextAttemptAt: number;
	state: 'pending' | 'error';
	/** Why the server refused it: error codes by field, or one code. */
	errors?: Record<string, string>;
	code?: string;
	discardedAt?: string;
	updatedAt: string;
}

export interface Store {
	all(): Promise<OutboxRecord[]>;
	get(id: string): Promise<OutboxRecord | undefined>;
	/**
	 * Reads and writes one record atomically: `change` returns the record to store, null to delete
	 * it, or undefined to leave it.
	 */
	update(
		id: string,
		change: (current: OutboxRecord | undefined) => OutboxRecord | null | undefined
	): Promise<void>;
}

/** Fields the form manages itself: never a change of the owner's. */
const CONTROL_FIELDS = new Set([
	'id',
	'revision',
	'then',
	'tournamentGradeShown',
	'tournamentNoteShown'
]);

export interface SaveInput {
	userId: string;
	mode: 'new' | 'edit';
	fields: Record<string, string>;
	/** The values the form showed when it was opened (or last saved). */
	shown: Record<string, string>;
	label: string;
	now: string;
}

/** Stores what the form holds, merged with what was already waiting for this match. */
export async function saveToOutbox(store: Store, input: SaveInput): Promise<OutboxRecord> {
	const id = input.fields.id;
	if (!isUuidV7(id)) throw new Error('A saved match needs its UUID');
	let saved!: OutboxRecord;
	await store.update(id, (stored) => {
		// What the owner removed from this device does not come back with a later save.
		const previous = stored?.discardedAt ? undefined : stored;
		const mode = previous?.mode ?? input.mode;
		const touched = new Set(previous?.touched);
		for (const [name, value] of Object.entries(input.fields)) {
			// A first save of a new match also counts its filled-in defaults. An emptied field
			// counts too: an earlier save may already have reached the server.
			const changed =
				value !== (input.shown[name] ?? '') || (mode === 'new' && !previous && value !== '');
			if (changed && !CONTROL_FIELDS.has(name)) touched.add(name);
		}
		// A pre-filled tournament grade or note left as it was is not a change.
		if (input.fields.tournamentGrade === input.fields.tournamentGradeShown) {
			touched.delete('tournamentGrade');
		}
		if (
			input.fields.tournamentNote !== undefined &&
			input.fields.tournamentNote === input.fields.tournamentNoteShown
		) {
			touched.delete('tournamentNote');
		}
		// A note the form no longer shows is not posted: what was typed before is kept.
		const fields = { ...input.fields };
		for (const name of touched) {
			const earlier = previous?.fields[name];
			if (fields[name] === undefined && earlier !== undefined) fields[name] = earlier;
		}
		saved = {
			id,
			userId: input.userId,
			mode,
			fields,
			touched: [...touched],
			label: input.label,
			version: (stored?.version ?? 0) + 1,
			attempts: 0,
			nextAttemptAt: 0,
			state: 'pending',
			updatedAt: input.now
		};
		return saved;
	});
	return saved;
}

/** "Remove from this device": the record stays, but is no longer shown or sent. */
export function discard(store: Store, id: string, now: string): Promise<void> {
	return store.update(id, (current) => current && { ...current, discardedAt: now });
}

/** This account's records that still have to reach the server, oldest first. */
export async function waiting(store: Store, userId: string): Promise<OutboxRecord[]> {
	return (await store.all())
		.filter((record) => record.userId === userId && !record.discardedAt)
		.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

const DATABASE = 'knhb-outbox';
const RECORDS = 'records';

function done<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

export function indexedDbStore(): Store {
	let opened: Promise<IDBDatabase> | undefined;
	const open = () => {
		opened ??= new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open(DATABASE, 1);
			request.onupgradeneeded = () => {
				request.result.createObjectStore(RECORDS, { keyPath: 'id' });
			};
			request.onsuccess = () => {
				const database = request.result;
				const forget = () => {
					opened = undefined;
				};
				// A later app version must be able to upgrade while this tab is open, and a connection
				// the browser closed is opened again on the next use.
				database.onversionchange = () => {
					database.close();
					forget();
				};
				database.onclose = forget;
				resolve(database);
			};
			request.onerror = () => reject(request.error);
		}).catch((error) => {
			opened = undefined;
			throw error;
		});
		return opened;
	};
	const records = async (mode: IDBTransactionMode) =>
		(await open()).transaction(RECORDS, mode).objectStore(RECORDS);

	return {
		all: async () => done<OutboxRecord[]>((await records('readonly')).getAll()),
		get: async (id) => done<OutboxRecord | undefined>((await records('readonly')).get(id)),
		async update(id, change) {
			const objects = await records('readwrite');
			await new Promise<void>((resolve, reject) => {
				const transaction = objects.transaction;
				// Committed, not just requested: only then is it safe to say "saved on this device".
				transaction.oncomplete = () => resolve();
				transaction.onerror = () => reject(transaction.error);
				transaction.onabort = () => reject(transaction.error);
				const read = objects.get(id);
				read.onsuccess = () => {
					const next = change(read.result as OutboxRecord | undefined);
					if (next === null) objects.delete(id);
					else if (next !== undefined) objects.put(next);
				};
			});
		}
	};
}
