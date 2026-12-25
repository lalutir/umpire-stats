// The schemas of the management forms: seasons, competitions and the merge of duplicate teams or
// venues. A refusal is one error code per field (the Dutch text is in nl.manage.errors). Relative
// imports only; no server code.

import { z } from 'zod';
import { CLASS_GROUPS, COMPETITION_SCOPES, DISCIPLINES } from './enums';
import { nl } from './i18n/nl';
import { cleanName } from './names';
import { isUuidV7 } from './uuid';

// As in match-form.ts: zod otherwise probes `new Function`, which the CSP reports.
z.config({ jitless: true });

export const MAX_COMPETITION = 120;
export const MAX_LEVEL = 80;

/** The scopes a competition can be given by hand; tournaments come from the sheet and the form. */
export const LOCAL_SCOPES = COMPETITION_SCOPES.filter((scope) => scope !== 'international');

const id = z.string('choice').refine(isUuidV7, 'choice');

/** '2026-2027': two years in a row. */
const seasonLabel = z
	.string('required')
	.trim()
	.min(1, 'required')
	.refine((value) => {
		const years = /^(20\d\d)-(20\d\d)$/.exec(value);
		return !!years && Number(years[2]) === Number(years[1]) + 1;
	}, 'label');

/** Whether the text is an existing day written as YYYY-MM-DD. */
export function realDate(value: string): boolean {
	const time = Date.parse(`${value}T00:00:00Z`);
	return (
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		!Number.isNaN(time) &&
		new Date(time).toISOString().startsWith(value)
	);
}

/** A date, or empty for the default of the season (1 August to 31 July). */
const seasonDate = z
	.string()
	.trim()
	.refine((value) => value === '' || realDate(value), 'date')
	.transform((value) => value || null)
	.default(null);

/** A value of the list, or null for an empty field. */
const optional = <T extends string>(values: readonly T[]) =>
	z
		.string()
		.default('')
		.refine((value) => value === '' || (values as readonly string[]).includes(value), 'choice')
		.transform((value) => (value === '' ? null : (value as T)));

export const seasonForm = z.object({ label: seasonLabel, start: seasonDate, end: seasonDate });

export const seasonDatesForm = z.object({ id, start: seasonDate, end: seasonDate });

export const rolloverForm = z.object({ from: id, to: seasonLabel });

/** What can also be changed on a tournament. */
export const competitionDetailsForm = z.object({
	discipline: optional(DISCIPLINES),
	level: z
		.string()
		.default('')
		.transform(cleanName)
		.pipe(z.string().max(MAX_LEVEL, 'too_long'))
		.transform((value) => value || null),
	classGroup: optional(CLASS_GROUPS)
});

export const competitionForm = competitionDetailsForm.extend({
	name: z
		.string('required')
		.transform(cleanName)
		.pipe(z.string().min(1, 'required').max(MAX_COMPETITION, 'too_long')),
	season: id,
	scope: z.enum(LOCAL_SCOPES, 'choice')
});

export type CompetitionDetails = z.output<typeof competitionDetailsForm>;
export type CompetitionInput = z.output<typeof competitionForm>;

export const mergeForm = z.object({
	source: id,
	target: id,
	/** The number of matches the preview showed. */
	count: z
		.string()
		.regex(/^\d{1,6}$/, 'invalid')
		.transform(Number)
});

export type FieldCodes = Record<string, string>;

export type Parsed<T> = { ok: true; data: T } | { ok: false; errors: FieldCodes };

export function parseFields<S extends z.ZodType>(
	schema: S,
	values: Record<string, string>
): Parsed<z.output<S>> {
	const result = schema.safeParse(values);
	if (result.success) return { ok: true, data: result.data };
	const errors: FieldCodes = {};
	for (const issue of result.error.issues) errors[String(issue.path[0])] ??= issue.message;
	return { ok: false, errors };
}

/** The error summary of a refused form: each code as its text, linked to its field. */
export function problemsOf(codes: FieldCodes = {}, fieldId = (field: string) => field) {
	const texts: Record<string, string> = nl.manage.errors;
	return Object.entries(codes).map(([field, code]) => ({
		field: field === '_form' ? undefined : fieldId(field),
		text: texts[code]
	}));
}
