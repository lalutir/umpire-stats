// An in-memory outbox store with the same contract as the IndexedDB one.

import type { OutboxRecord, Store } from '../../src/lib/offline/outbox';

export function memoryStore(): Store {
	const records = new Map<string, OutboxRecord>();
	return {
		all: async () => structuredClone([...records.values()]),
		get: async (id) => structuredClone(records.get(id)),
		update: async (id, change) => {
			const next = change(structuredClone(records.get(id)));
			if (next === null) records.delete(id);
			else if (next !== undefined) records.set(id, structuredClone(next));
		}
	};
}
