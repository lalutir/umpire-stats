// Applies one record of a device's outbox. The match id is the idempotency key: a match that does
// not exist yet is created as the new-match form would; a stored match gets only the fields the
// owner touched, over its current values, through the same parsing and saving as the edit form. A
// record delivered twice therefore writes nothing the second time. A deleted match stays deleted.

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { FEEDBACK_ITEMS, FEEDBACK_SOURCES } from '../../feedback-items';
import {
	FIELD_NAMES,
	itemField,
	MAX_NOTE_RAW,
	MAX_NOTES,
	NOTE_FIELDS,
	OPTIONAL_FIELDS,
	parseMatchForm,
	scoreField,
	type FieldErrors,
	type FormValues
} from '../../match-form';
import { isUuidV7 } from '../../uuid';
import type { AppDatabase } from '../db/client';
import { match } from '../db/schema';
import { loadForEdit } from './form-data';
import { MatchFormError, saveEdit, saveNewMatch, type SaveContext } from './save';

const fieldName = z.enum(FIELD_NAMES as [string, ...string[]]);

export const outboxSchema = z
	.object({
		id: z.string().refine(isUuidV7),
		userId: z.string().min(1).max(100),
		mode: z.enum(['new', 'edit']),
		fields: z.partialRecord(fieldName, z.string().max(MAX_NOTE_RAW)),
		touched: z.array(fieldName).max(FIELD_NAMES.length)
	})
	// A touched field without a value would otherwise blank the stored one.
	.refine((post) => post.touched.every((name) => post.fields[name] !== undefined))
	// Only a note may be long (the parser holds it to its own limit).
	.refine((post) =>
		Object.entries(post.fields).every(
			([name, value]) => NOTE_FIELDS.includes(name) || (value ?? '').length <= MAX_NOTES * 2
		)
	);

export type OutboxPost = z.output<typeof outboxSchema>;

export type SyncAnswer =
	| { status: 200; body: { ok: true } }
	| { status: 400; body: { errors: FieldErrors } }
	| { status: 409; body: { code: 'user' | 'deleted' | 'missing' } };

const OK: SyncAnswer = { status: 200, body: { ok: true } };
const conflict = (code: 'user' | 'deleted' | 'missing'): SyncAnswer => ({
	status: 409,
	body: { code }
});

/** The stored values with the touched fields laid over them. */
function merge(stored: FormValues, post: OutboxPost): FormValues {
	const touched = new Set<string>(post.touched);
	const values: FormValues = { ...stored };
	// A grade is one thing: its direct grade and its item scores travel together.
	for (const source of FEEDBACK_SOURCES) {
		const group = [
			scoreField(source),
			...FEEDBACK_ITEMS[source].map((item) => itemField(source, item))
		];
		if (group.some((name) => touched.has(name))) for (const name of group) touched.add(name);
	}
	for (const name of touched) {
		if (name !== 'id' && name !== 'revision') values[name] = post.fields[name] ?? '';
	}
	// Untouched, the tournament grade is left alone; touched, it counts even if it looks pre-filled.
	if (!touched.has('tournamentGrade')) values.tournamentGrade = '';
	values.tournamentGradeShown = '';
	// A note or tournament link that was not touched is not posted, so it is left as it is.
	for (const name of OPTIONAL_FIELDS) if (!touched.has(name)) delete values[name];
	return values;
}

function parse(
	values: FormValues | OutboxPost['fields'],
	dateRequired: boolean,
	stored?: FormValues
) {
	const form = new FormData();
	for (const [name, value] of Object.entries(values)) form.set(name, value ?? '');
	return parseMatchForm(form, { dateRequired, stored });
}

export function applyOutbox(db: AppDatabase, post: OutboxPost, context: SaveContext): SyncAnswer {
	if (post.userId !== context.userId) return conflict('user');
	const row = db
		.select({ deletedAt: match.deletedAt })
		.from(match)
		.where(eq(match.id, post.id))
		.get();
	try {
		if (!row) {
			if (post.mode !== 'new') return conflict('missing');
			const parsed = parse({ ...post.fields, id: post.id }, true);
			if (!parsed.ok) return { status: 400, body: { errors: parsed.errors } };
			saveNewMatch(db, parsed.data, context);
			return OK;
		}
		if (row.deletedAt !== null) return conflict('deleted');
		const stored = loadForEdit(db, post.id);
		if (!stored) return conflict('missing');
		const parsed = parse(merge(stored.values, post), stored.values.date !== '', stored.values);
		if (!parsed.ok) return { status: 400, body: { errors: parsed.errors } };
		return saveEdit(db, post.id, parsed.data, context) ? OK : conflict('missing');
	} catch (error) {
		if (!(error instanceof MatchFormError)) throw error;
		return { status: 400, body: { errors: { [error.field]: error.code } } };
	}
}
