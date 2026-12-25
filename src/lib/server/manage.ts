// What the management routes share: one post of one form, with the logged-in check, the schema and
// the refusals of the database layer turned into field errors.

import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import type { z } from 'zod';
import { parseFields, type FieldCodes } from '../competition-form';
import { readForm } from './auth/schemas';
import { ManageError, type ManageContext } from './db/seasons';
import { isOwner, runContext } from './import/http';
import { toPublic } from '../urls';

export interface Refusal {
	/** Which form of the page was posted. */
	form: string;
	/** What was typed, so it is not lost. */
	values: Record<string, string>;
	/** Error code per field; '_form' for the form as a whole. */
	errors: FieldCodes;
}

/**
 * Parses the posted form and runs `write` for the owner. `write` returns where to go next. A
 * refusal comes back as `Refusal` with nothing changed.
 */
export async function submit<S extends z.ZodType>(
	event: Pick<RequestEvent, 'locals' | 'request' | 'getClientAddress'>,
	form: string,
	schema: S,
	write: (context: ManageContext, data: z.output<S>) => string,
	/** What is kept of each posted value. */
	limit = 500
) {
	const refuse = (status: number, values: Record<string, string>, errors: FieldCodes) =>
		fail(status, { form, values, errors } satisfies Refusal);
	const { locals } = event;
	if (!isOwner(locals)) return refuse(403, {}, { _form: 'unauthorised' });

	const values: Record<string, string> = {};
	for (const [key, value] of await readForm(event.request)) {
		if (typeof value === 'string') values[key] = value.slice(0, limit);
	}
	const parsed = parseFields(schema, values);
	if (!parsed.ok) return refuse(400, values, parsed.errors);

	let to: string;
	try {
		to = write(runContext(event, locals.user.id), parsed.data);
	} catch (cause) {
		if (cause instanceof ManageError) return refuse(400, values, { [cause.field]: cause.code });
		throw cause;
	}
	redirect(303, toPublic(to));
}
