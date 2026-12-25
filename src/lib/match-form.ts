// The schema of the match form, used by the browser before it submits and by the server on every
// post. It turns the posted strings into typed data, or into one error code per field (the Dutch
// text of a code is in nl.matches.errors). Field names are the ids of the inputs, so an error can
// link to its field. Relative imports only; no server code.

import { z } from 'zod';
import { DISCIPLINES, MATCH_SCOPES, MATCH_STATUSES } from './enums';
import { FEEDBACK_ITEMS, FEEDBACK_SOURCES, itemGrade, type FeedbackSource } from './feedback-items';
import { cleanName, normalizeName } from './names';
import { isUuidV7 } from './uuid';

// Before any schema is built: zod otherwise probes `new Function`, which the CSP reports.
z.config({ jitless: true });

export const MAX_NAME = 120;
export const MAX_SHORT = 80;
export const MAX_NOTES = 5000;
/** One feedback note. */
export const MAX_NOTE = 5000;
/** What is kept of a posted note: far above MAX_NOTE, so an old long note is never cut short. */
export const MAX_NOTE_RAW = 50000;
export const MAX_CARDS = 50;
export const MAX_SCORE = 99;

/** A grade from 1 to 10, with a comma or a dot. Null for anything else. */
export function parseGrade(value: string): number | null {
	const text = value.trim();
	if (!/^\d{1,2}([.,]\d+)?$/.test(text)) return null;
	const grade = Number(text.replace(',', '.'));
	return grade >= 1 && grade <= 10 ? grade : null;
}

/** A grade as the input shows it: a decimal comma, all decimals (so it comes back unchanged). */
export function gradeText(score: number): string {
	return String(score).replace('.', ',');
}

/** The key of a tournament and season in the grades the form pre-fills. */
export function tournamentKey(seasonLabel: string, name: string): string {
	return `${seasonLabel}|${normalizeName(name)}`;
}

function isRealDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const year = Number(value.slice(0, 4));
	const date = new Date(`${value}T00:00:00Z`);
	return (
		year >= 2000 &&
		year <= 2100 &&
		!Number.isNaN(date.getTime()) &&
		date.toISOString().startsWith(value)
	);
}

/** A note as it is stored and compared: LF line breaks, no surrounding blank space. */
export function normaliseNote(value: string): string {
	return value.replace(/\r\n?/g, '\n').trim();
}

const name = (max: number) =>
	z
		.string()
		.transform(cleanName)
		.pipe(z.string().max(max, 'too_long'))
		.transform((value) => value || null);

const whole = (max: number) =>
	z
		.string()
		.trim()
		.refine((value) => value === '' || (/^\d{1,3}$/.test(value) && Number(value) <= max), 'number')
		.transform((value) => (value === '' ? null : Number(value)));

const grade = z
	.string()
	.trim()
	.refine((value) => value === '' || parseGrade(value) !== null, 'grade')
	.transform((value) => (value === '' ? null : parseGrade(value)));

const fields = z.object({
	id: z.string().refine((value) => value === '' || isUuidV7(value), 'invalid'),
	revision: whole(999),
	scope: z.enum(MATCH_SCOPES, 'choice'),
	date: z
		.string()
		.trim()
		.refine((value) => value === '' || isRealDate(value), 'date')
		.transform((value) => value || null),
	status: z.enum(MATCH_STATUSES, 'choice'),
	discipline: z.enum(['', ...DISCIPLINES], 'choice').transform((value) => value || null),
	competition: name(MAX_NAME),
	tournament: name(MAX_NAME),
	category: name(MAX_SHORT),
	round: name(MAX_SHORT),
	homeTeam: name(MAX_NAME),
	awayTeam: name(MAX_NAME),
	homeCountry: name(MAX_SHORT),
	awayCountry: name(MAX_SHORT),
	partner: name(MAX_NAME),
	cardsGreen: whole(MAX_CARDS),
	cardsYellow: whole(MAX_CARDS),
	cardsRed: whole(MAX_CARDS),
	homeScore: whole(MAX_SCORE),
	awayScore: whole(MAX_SCORE),
	notes: z
		.string()
		.transform((value) => value.replace(/\r\n?/g, '\n').trim())
		.pipe(z.string().max(MAX_NOTES, 'too_long'))
		.transform((value) => value || null),
	tournamentGrade: grade,
	tournamentGradeShown: grade.catch(null),
	/** The tournament of the owner's list: undefined when not posted, null for none. */
	tournamentLink: z
		.string()
		.refine((value) => value === '' || isUuidV7(value), 'choice')
		.transform((value) => value || null)
		.optional(),
	then: z.enum(['list', 'new']).catch('list')
});

export interface GradeEntry {
	score10: number;
	/** Item scores by item code, or null for a grade typed directly. */
	items: Record<string, number> | null;
}

export type MatchFormData = z.output<typeof fields> & {
	grades: Partial<Record<FeedbackSource, GradeEntry>>;
	/** The posted notes by source. A source that was not posted is left as it is. */
	sourceNotes: Partial<Record<FeedbackSource, string>>;
	/** Undefined when not posted: left as it is. */
	tournamentNote: string | undefined;
	/** The pre-filled text the form showed; undefined when not posted (the outbox). */
	tournamentNoteShown: string | undefined;
};

export type FormValues = Record<string, string>;
export type FieldErrors = Record<string, string>;

export type ParsedMatchForm =
	| { ok: true; values: FormValues; data: MatchFormData }
	| { ok: false; values: FormValues; errors: FieldErrors };

export const scoreField = (source: FeedbackSource) => `grade.${source}.score`;
export const itemField = (source: FeedbackSource, item: string) => `grade.${source}.item.${item}`;
export const noteField = (source: FeedbackSource) => `grade.${source}.note`;

/** The fields that hold a note: only these are absent from the values when not posted. */
export const NOTE_FIELDS: readonly string[] = [
	...FEEDBACK_SOURCES.map(noteField),
	'tournamentNote',
	'tournamentNoteShown'
];

/** The fields that are absent from the values when not posted, and are then left as they are. */
export const OPTIONAL_FIELDS: readonly string[] = [...NOTE_FIELDS, 'tournamentLink'];

/** Every field the form can post. */
export const FIELD_NAMES: readonly string[] = [
	...Object.keys(fields.shape),
	...FEEDBACK_SOURCES.flatMap((source) => [
		scoreField(source),
		...FEEDBACK_ITEMS[source].map((item) => itemField(source, item))
	]),
	...NOTE_FIELDS
];

function readGrade(
	values: FormValues,
	source: FeedbackSource,
	errors: FieldErrors
): GradeEntry | null {
	const direct = values[scoreField(source)].trim();
	const codes = FEEDBACK_ITEMS[source];
	const answered = codes.filter((item) => values[itemField(source, item)] !== '');
	if (answered.length === 0) {
		if (direct === '') return null;
		const score10 = parseGrade(direct);
		if (score10 !== null) return { score10, items: null };
		errors[scoreField(source)] = 'grade';
		return null;
	}
	if (direct !== '') {
		errors[scoreField(source)] = 'grade_both';
		return null;
	}
	const items: Record<string, number> = {};
	for (const item of codes) {
		const value = values[itemField(source, item)];
		if (!/^[1-5]$/.test(value)) {
			errors[itemField(source, item)] = 'items_partial';
			return null;
		}
		items[item] = Number(value);
	}
	return { score10: itemGrade(Object.values(items), codes.length)!, items };
}

/**
 * Parses a posted match form. `dateRequired` is true except for a stored match without a date.
 * The grades per source are only read for a national match: an international tournament has one
 * grade (tournamentGrade). Notes are never grades. A note over the limit is accepted when it is
 * the stored one (`stored`, the form values as loaded), such as a long imported text.
 */
export function parseMatchForm(
	form: FormData,
	options: { dateRequired: boolean; stored?: FormValues }
): ParsedMatchForm {
	const values: FormValues = {};
	for (const field of FIELD_NAMES) {
		const value = form.get(field);
		const isNote = NOTE_FIELDS.includes(field);
		if (typeof value === 'string') {
			values[field] = value.slice(0, isNote ? MAX_NOTE_RAW : MAX_NOTES * 2);
		} else if (!OPTIONAL_FIELDS.includes(field)) values[field] = '';
	}

	const errors: FieldErrors = {};
	const result = fields.safeParse(values);
	if (!result.success) {
		for (const issue of result.error.issues) errors[String(issue.path[0])] ??= issue.message;
	}
	if (options.dateRequired && values.date.trim() === '') errors.date = 'date_required';

	const note = (field: string): string | undefined => {
		if (values[field] === undefined) return undefined;
		const text = normaliseNote(values[field]);
		if (text.length > MAX_NOTE && text !== normaliseNote(options.stored?.[field] ?? '')) {
			errors[field] = 'too_long';
		}
		return text;
	};
	const sourceNotes: MatchFormData['sourceNotes'] = {};
	for (const source of FEEDBACK_SOURCES) {
		const text = note(noteField(source));
		if (text !== undefined) sourceNotes[source] = text;
	}
	const tournamentNote = note('tournamentNote');
	const shownNote = values.tournamentNoteShown;
	const tournamentNoteShown = shownNote === undefined ? undefined : normaliseNote(shownNote);
	if (values.status !== 'played' && Object.values(sourceNotes).some(Boolean)) {
		errors.status = 'grades_not_played';
	}

	const grades: MatchFormData['grades'] = {};
	if (values.scope === 'national') {
		for (const source of FEEDBACK_SOURCES) {
			const entry = readGrade(values, source, errors);
			if (entry) grades[source] = entry;
		}
		if (values.status !== 'played' && Object.keys(grades).length > 0) {
			errors.status = 'grades_not_played';
		}
	} else if (
		(values.tournamentGrade.trim() !== '' || !!tournamentNote) &&
		cleanName(values.tournament) === ''
	) {
		errors.tournament = 'tournament_required';
	}

	if (!result.success || Object.keys(errors).length > 0) return { ok: false, values, errors };
	return {
		ok: true,
		values,
		data: { ...result.data, grades, sourceNotes, tournamentNote, tournamentNoteShown }
	};
}
