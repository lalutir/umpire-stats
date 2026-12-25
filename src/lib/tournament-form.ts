// The schemas of the tournament pages. A refusal is one error code per field (the Dutch text is in
// nl.manage.errors). Relative imports only; no server code.

import { z } from 'zod';
import { realDate } from './competition-form';
import { COMPETITION_SCOPES, DISCIPLINES } from './enums';
import { MAX_NOTE, MAX_NOTE_RAW, normaliseNote } from './match-form';
import { cleanName } from './names';
import { isUuidV7 } from './uuid';

// As in match-form.ts: zod otherwise probes `new Function`, which the CSP reports.
z.config({ jitless: true });

export const MAX_TOURNAMENT = 120;
export { MAX_NOTE_RAW };

const id = z.string('choice').refine(isUuidV7, 'choice');

/** An id, or null for an empty field. */
const optionalId = z
	.string()
	.default('')
	.refine((value) => value === '' || isUuidV7(value), 'choice')
	.transform((value) => value || null);

const date = z
	.string('required')
	.trim()
	.min(1, 'required')
	.refine((value) => realDate(value), 'date');

export const tournamentForm = z.object({
	name: z
		.string('required')
		.transform(cleanName)
		.pipe(z.string().min(1, 'required').max(MAX_TOURNAMENT, 'too_long')),
	season: id,
	discipline: z
		.string()
		.default('')
		.refine((value) => value === '' || (DISCIPLINES as readonly string[]).includes(value), 'choice')
		.transform((value) => (value === '' ? null : (value as (typeof DISCIPLINES)[number]))),
	scope: z.enum(COMPETITION_SCOPES, 'choice'),
	venue: optionalId,
	competition: optionalId
});

export const dayForm = z.object({ date });
export const dayDateForm = z.object({ day: id, date });
export const dayIdForm = z.object({ day: id });
export const dayNoteForm = z.object({
	day: id,
	body: z.string().default('').transform(normaliseNote).pipe(z.string().max(MAX_NOTE, 'too_long'))
});

export type TournamentInput = z.output<typeof tournamentForm>;
