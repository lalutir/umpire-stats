// zod schemas for every input boundary of the auth layer: the login forms, the settings actions
// and the CLI's email argument. Form fields arrive as strings (or File objects, which are
// ignored); everything is trimmed and length-bounded before it reaches a database or a hash.

import { z } from 'zod';
import { isUuidV7 } from '../../uuid';

/** Deliberately loose: the real check is whether a user with this address exists. */
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An email address as the CLI accepts it: trimmed, lower-cased, at most 254 characters. */
export const cliEmailSchema = z.string().trim().toLowerCase().max(254).regex(EMAIL_SHAPE);

const redirectTo = z.string().max(512).optional();

/** First login step. The password is never trimmed: spaces may be part of it. */
export const passwordFormSchema = z.object({
	email: z.string().trim().min(1).max(254),
	password: z.string().min(1).max(256),
	redirectTo
});

/** A 6-digit TOTP code (spaces allowed) or a recovery code (letters, digits, dash). */
export const secondFactorFormSchema = z.object({
	code: z
		.string()
		.trim()
		.min(1)
		.max(32)
		.regex(/^[A-Za-z0-9 -]+$/),
	redirectTo
});

/** A TOTP code only, as typed on the setup and recovery-code pages. Spaces are removed. */
export const totpCodeFormSchema = z.object({
	code: z
		.string()
		.trim()
		.transform((value) => value.replace(/\s+/g, ''))
		.pipe(z.string().regex(/^\d{6}$/))
});

export const sessionIdFormSchema = z.object({
	sessionId: z.string().refine(isUuidV7)
});

/**
 * The submitted form. A body that is not a form (SvelteKit lets a text/plain POST through to the
 * action, and a broken multipart body fails too) comes back as an empty form, so the action
 * answers with its usual 400 instead of an unhandled TypeError (a 500 with a stack trace in the
 * log for every probe an internet scanner sends to /login).
 */
export async function readForm(request: Pick<Request, 'formData'>): Promise<FormData> {
	try {
		return await request.formData();
	} catch {
		return new FormData();
	}
}

/**
 * Parses a submitted form with a schema. Only string values are considered; a repeated field
 * keeps its last value. Returns the data or null: callers answer with one generic message.
 */
export function parseForm<S extends z.ZodType>(schema: S, form: FormData): z.output<S> | null {
	const values: Record<string, string> = {};
	for (const [key, value] of form.entries()) {
		if (typeof value === 'string') values[key] = value;
	}
	const result = schema.safeParse(values);
	return result.success ? result.data : null;
}
