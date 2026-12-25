import { describe, expect, it } from 'vitest';
import { discard, saveToOutbox, waiting, type SaveInput } from '../../src/lib/offline/outbox';
import { uuidv7 } from '../../src/lib/uuid';
import { memoryStore } from '../helpers/outbox';

const id = uuidv7();

function input(changes: Partial<SaveInput> = {}): SaveInput {
	return {
		userId: 'owner',
		mode: 'new',
		fields: { id, homeTeam: 'HC Proef H1', awayTeam: '', notes: '', then: 'list' },
		shown: { id, homeTeam: '', awayTeam: '', notes: '' },
		label: 'HC Proef H1',
		now: '2026-09-12T15:00:00.000Z',
		...changes
	};
}

describe('saveToOutbox', () => {
	it('marks the filled in fields of a new match, never the control fields', async () => {
		const record = await saveToOutbox(memoryStore(), input());
		expect(record).toMatchObject({ id, mode: 'new', version: 1, state: 'pending', attempts: 0 });
		expect(record.touched).toEqual(['homeTeam']);
	});

	it('marks only what differs from the loaded values of a stored match', async () => {
		const record = await saveToOutbox(
			memoryStore(),
			input({
				mode: 'edit',
				fields: { id, homeTeam: 'HC Proef H1', notes: 'Later', revision: '3' },
				shown: { id, homeTeam: 'HC Proef H1', notes: '', revision: '2' }
			})
		);
		expect(record.touched).toEqual(['notes']);
	});

	it('keeps one record per match, adding up what was touched and clearing an error', async () => {
		const store = memoryStore();
		const first = await saveToOutbox(store, input());
		await store.update(id, (current) => ({
			...current!,
			state: 'error',
			attempts: 3,
			errors: { date: 'date_required' }
		}));
		const second = await saveToOutbox(
			store,
			// Opened again as an edit, and a field emptied.
			input({
				mode: 'edit',
				fields: { ...first.fields, homeTeam: '', notes: 'Regen' },
				shown: first.fields
			})
		);
		expect(second).toMatchObject({ mode: 'new', version: 2, state: 'pending', attempts: 0 });
		expect(second.errors).toBeUndefined();
		expect(second.touched.sort()).toEqual(['homeTeam', 'notes']);
		expect(await store.all()).toHaveLength(1);
	});

	it('marks a field emptied on a new match whose earlier save was already delivered', async () => {
		const record = await saveToOutbox(
			memoryStore(),
			input({ shown: { id, homeTeam: 'HC Proef H1', awayTeam: '', notes: 'Regen' } })
		);
		expect(record.touched.sort()).toEqual(['homeTeam', 'notes']);
	});

	it('does not count a pre-filled tournament grade as typed', async () => {
		const record = await saveToOutbox(
			memoryStore(),
			input({ fields: { id, tournamentGrade: '7,4', tournamentGradeShown: '7,4' } })
		);
		expect(record.touched).toEqual([]);
	});

	it('does not count a pre-filled tournament note as typed', async () => {
		const record = await saveToOutbox(
			memoryStore(),
			input({ fields: { id, tournamentNote: 'Sterk', tournamentNoteShown: 'Sterk' } })
		);
		expect(record.touched).toEqual([]);
	});

	it('keeps a typed note that a later save no longer posts', async () => {
		const store = memoryStore();
		const first = await saveToOutbox(
			store,
			input({ fields: { id, status: 'played', 'grade.self.note': 'Onderweg' }, shown: { id } })
		);
		// Switched to scheduled: the form then has no note field.
		const second = await saveToOutbox(
			store,
			input({ fields: { id, status: 'scheduled' }, shown: first.fields })
		);
		expect(second.fields['grade.self.note']).toBe('Onderweg');
		expect(second.touched).toContain('grade.self.note');
		// Back to played and emptied: the cleared note replaces the kept one.
		const third = await saveToOutbox(
			store,
			input({
				fields: { id, status: 'played', 'grade.self.note': '' },
				shown: { ...second.fields }
			})
		);
		expect(third.fields['grade.self.note']).toBe('');
	});

	it('refuses a form without a match id', async () => {
		await expect(saveToOutbox(memoryStore(), input({ fields: { id: '' } }))).rejects.toThrow();
	});
});

describe('discard and waiting', () => {
	it('keeps a discarded record but no longer lists it, until it is saved again', async () => {
		const store = memoryStore();
		await saveToOutbox(store, input());
		await discard(store, id, '2026-09-12T16:00:00.000Z');
		expect(await waiting(store, 'owner')).toEqual([]);
		expect(await store.get(id)).toMatchObject({ discardedAt: '2026-09-12T16:00:00.000Z' });
		await saveToOutbox(store, input());
		expect(await waiting(store, 'owner')).toHaveLength(1);
	});

	it('does not bring back discarded changes with a later save', async () => {
		const store = memoryStore();
		await saveToOutbox(store, input());
		await discard(store, id, '2026-09-12T16:00:00.000Z');
		const fields = { id, homeTeam: 'HC Proef H1', notes: 'Later' };
		const record = await saveToOutbox(
			store,
			input({ mode: 'edit', fields, shown: { ...fields, notes: '' } })
		);
		expect(record).toMatchObject({ mode: 'edit', version: 2, touched: ['notes'] });
	});

	it("lists only this account's records", async () => {
		const store = memoryStore();
		await saveToOutbox(store, input({ userId: 'somebody-else' }));
		expect(await waiting(store, 'owner')).toEqual([]);
	});
});
