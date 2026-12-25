// The schema of the form of a feedback entry. A refusal is one code per field (the Dutch text is in
// nl.feedback.errors). Relative imports only; no server code.

import { z } from 'zod';
import { realDate } from './competition-form';
import { FEEDBACK_FROM, FEEDBACK_TYPES, POINT_STATUSES } from './enums';
import { FEEDBACK_ITEMS } from './feedback-items';
import { cleanName } from './names';
import { isUuidV7 } from './uuid';

// As in match-form.ts: zod otherwise probes `new Function`, which the CSP reports.
z.config({ jitless: true });

export const MAX_FROM_NAME = 100;
export const MAX_FEEDBACK_TEXT = 4000;

export const feedbackEntryForm = z
	.object({
		date: z.string('required').min(1, 'required').refine(realDate, 'date'),
		from: z.enum(FEEDBACK_FROM, 'choice'),
		fromName: z
			.string()
			.default('')
			.transform(cleanName)
			.pipe(z.string().max(MAX_FROM_NAME, 'too_long'))
			.transform((value) => value || null),
		type: z.enum(FEEDBACK_TYPES, 'choice'),
		item: z
			.union([z.literal(''), z.enum(FEEDBACK_ITEMS.coach)], 'choice')
			.default('')
			.transform((value) => value || null),
		match: z
			.string()
			.default('')
			.refine((value) => value === '' || isUuidV7(value), 'choice')
			.transform((value) => value || null),
		text: z
			.string('required')
			.transform((value) => value.replace(/\r\n?/g, '\n').trim())
			.pipe(z.string().min(1, 'required').max(MAX_FEEDBACK_TEXT, 'too_long'))
	})
	.transform(({ date, from, match, ...rest }) => ({
		...rest,
		entryDate: date,
		fromKind: from,
		matchId: match
	}));

export const newEntryId = z.object({ id: z.string().refine(isUuidV7) });

export const revisionSeen = z.object({ revision: z.coerce.number().int().positive() });

/** '' stops a tip being a development point. */
export const pointForm = z.object({
	status: z
		.union([z.literal(''), z.enum(POINT_STATUSES)])
		.transform((value) => (value === '' ? null : value))
});
