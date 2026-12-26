// Reads one RefAssist feedback PDF into a ParsedForm, as described in docs/FORMS.md:
//
//   - the kind (self, partner, coach, team) from the title,
//   - per "BEOORDELING <ITEM>" block the selected option: the option text printed in a bold font,
//   - the template (T1, T2, T3) from the option texts, which also gives the scale,
//   - the header: labels in regular font, values in bold, each value belonging to the label row
//     above it (values wrap), the people block with names above their regular role label,
//   - the free text.
//
// A form is only accepted when it is completely known: a known kind, exactly the item set of that
// kind and template, exactly one selected option per item, one template throughout, and the
// fields the match needs. Anything else is an error with a code; the importer reports it and
// writes nothing. Pure over text items (parseItems) so tests need no PDF; parsePdf adds pdfjs.

import type { FormVersion } from '../../../enums';
import { parseDutchDateTime } from '../../../time';
import { extractTextItems, PdfReadError, type TextItem } from './extract';
import {
	expectedItems,
	gradeOf,
	itemForHeading,
	kindFromTitle,
	optionsIn,
	TEMPLATES,
	type FormKind,
	type ItemCode,
	type TemplateId
} from './forms';
import { compact, SAME_LINE, toLines, toRuns, type Line, type Run } from './layout';

export type ParseErrorCode =
	| 'not_a_pdf'
	| 'unreadable'
	| 'too_many_pages'
	| 'no_text'
	| 'unknown_form'
	| 'unknown_item'
	| 'item_set_mismatch'
	| 'option_missing'
	| 'option_ambiguous'
	| 'mixed_templates'
	| 'missing_field'
	| 'invalid_date';

export interface ParseError {
	code: ParseErrorCode;
	/** English, for logs and the raw row; the UI shows its own Dutch text per code. */
	message: string;
}

/** Bump when the shape of ParsedForm changes, so stored raw rows stay readable. */
export const PARSED_FORM_VERSION = 1;

export interface ParsedForm {
	schemaVersion: typeof PARSED_FORM_VERSION;
	kind: FormKind;
	template: TemplateId;
	formVersion: FormVersion;
	scaleMax: 3 | 5;
	author: {
		/** The person who filled the form in; null on a team form. */
		name: string | null;
		/** The slot on this match, e.g. 'Scheidsrechter-2'; null on a team form. */
		role: string | null;
		/** Which team filled a team form in. */
		side: 'home' | 'away' | null;
	};
	/** "Doorgestuurd op" as printed (dd-mm-yyyy hh:mm, local time); null on the oldest forms. */
	submittedAtLocal: string | null;
	/** "Gaat over": the umpire who is evaluated (always the owner). */
	subjectName: string | null;
	match: {
		home: string;
		away: string;
		/** "Startdatum" as printed (dd-mm-yyyy hh:mm, local time). */
		startLocal: string;
		address: string | null;
		klasse: string | null;
		poule: string | null;
		accommodation: string | null;
		result: string | null;
	};
	/** The people block, as printed: label ('Scheidsrechter 1') and name (null: not published). */
	people: Array<{ role: string; name: string | null }>;
	items: Array<{ code: ItemCode; score: number }>;
	rawTotal: number;
	rawMax: number;
	score10: number;
	note: string | null;
	warnings: string[];
}

export type ParseResult = { ok: true; form: ParsedForm } | { ok: false; error: ParseError };

class FormError extends Error {
	constructor(
		readonly code: ParseErrorCode,
		message: string
	) {
		super(message);
	}
}

const LABEL_FIELDS: Record<string, string> = {
	ingevulddoor: 'filledBy',
	doorgestuurdop: 'submittedAt',
	gaatover: 'subject',
	thuisploeg: 'home',
	uitploeg: 'away',
	startdatum: 'start',
	adres: 'address',
	klasse: 'klasse',
	poule: 'poule',
	accommodatie: 'accommodation',
	resultaat: 'result'
};

// Real forms print the labels of the first row in bold, like a value. Further down bold always is a
// value: a team form answers "Ingevuld door" with "Thuisploeg", which reads like a label.
const FIRST_ROW_LABELS = new Set(['ingevulddoor', 'doorgestuurdop', 'gaatover']);

const ROLE_LABEL =
	/^(scheidsrechter\d|scheidscoach|scheidsrechterscoach|waarnemer|bondgedelegeerde\d|locatieleiding|reservescheidsrechter|wedstrijdofficial\d?)$/;
const NOT_PUBLISHED = 'nietgepubliceerd';
const NOTE_HEADINGS = ['eventuelenaderetoelichting', 'naderetoelichting', 'toelichting'];
const PAGE_NUMBER = /^\d+\s*\/\s*\d+$/;
/** A step down this large between two lines is the start of the next page, not a line break. */
const PAGE_JUMP = 500;

function text(runs: Run[]): string {
	return [...runs]
		.sort((a, b) => a.y - b.y || a.x0 - b.x0)
		.map((run) => run.text)
		.join(' ')
		.replace(/\s+/g, ' ')
		.trim();
}

// --- Item blocks -------------------------------------------------------------------------------

interface Block {
	item: ItemCode;
	template: TemplateId;
	score: number;
}

function readBlocks(lines: Line[], headings: number[], end: number): Block[] {
	const blocks: Block[] = [];
	headings.forEach((start, index) => {
		const heading = lines[start];
		const rest = compact(heading.text).slice('beoordeling'.length);
		const item = itemForHeading(rest);
		if (!item) throw new FormError('unknown_item', `Unknown item heading "${heading.text}"`);

		const stop = Math.min(headings[index + 1] ?? end, end);
		const bold = lines
			.slice(start + 1, stop)
			.map((line) => line.boldText)
			.filter(Boolean)
			.join(' ');
		const found = optionsIn(bold);
		if (found.length === 0) {
			throw new FormError('option_missing', `No selected option found for ${item}`);
		}
		if (found.length > 1) {
			throw new FormError('option_ambiguous', `More than one option is selected for ${item}`);
		}
		blocks.push({ item, template: found[0].template, score: found[0].score });
	});
	return blocks;
}

// --- Header ------------------------------------------------------------------------------------

/** Labels at the same height (within a line) share a row; rows are numbered top to bottom. */
function rowIndexOf(labels: Run[], label: Run): number {
	const rows: number[] = [];
	for (const other of [...labels].sort((a, b) => a.y - b.y)) {
		if (rows.length === 0 || Math.abs(other.y - rows[rows.length - 1]) > SAME_LINE) {
			rows.push(other.y);
		}
	}
	return rows.findIndex((y) => Math.abs(y - label.y) <= SAME_LINE);
}

function sameColumn(value: Run, label: Run, tolerance: number): boolean {
	return Math.abs(value.x0 - label.x0) <= tolerance;
}

function overlapsColumn(value: Run, label: Run): boolean {
	return value.x1 >= label.x0 - 6 && value.x0 <= label.x1 + 6;
}

/**
 * The name printed above a role label: the bold lines directly above it, in the same column. A
 * value that is not published is printed as "Niet gepubliceerd" (any font) and gives null.
 */
function nameAbove(role: Run, candidates: Run[]): { name: string | null; used: Run[] } {
	const near = candidates.filter((run) => run.y < role.y - 1 && run.y > role.y - 4 * role.size);
	let column = near.filter((run) => sameColumn(run, role, 12));
	if (column.length === 0) column = near.filter((run) => overlapsColumn(run, role));
	column.sort((a, b) => b.y - a.y);
	if (column.length === 0) return { name: null, used: [] };

	const first = column[0];
	if (compact(first.text) === NOT_PUBLISHED) return { name: null, used: [first] };
	if (!first.bold) return { name: null, used: [] };

	// A long name wraps onto lines above: take bold lines while they stay close together.
	const used: Run[] = [];
	let previous = first.y + SAME_LINE;
	for (const run of column) {
		if (!run.bold || previous - run.y > 1.8 * run.size + SAME_LINE) break;
		used.push(run);
		previous = Math.min(previous, run.y);
	}
	return { name: text(used), used };
}

interface Header {
	fields: Record<string, string>;
	people: Array<{ role: string; name: string | null }>;
}

function readHeader(runs: Run[]): Header {
	const fieldOf = new Map<Run, string>();
	const roles: Run[] = [];
	for (const run of runs) {
		const key = compact(run.text);
		if (LABEL_FIELDS[key] && (!run.bold || FIRST_ROW_LABELS.has(key))) {
			fieldOf.set(run, LABEL_FIELDS[key]);
		} else if (!run.bold && ROLE_LABEL.test(key)) roles.push(run);
	}
	const labels = [...fieldOf.keys()];
	const others = runs.filter((run) => !fieldOf.has(run) && !roles.includes(run));

	// People: each role label has its name above it.
	const used = new Set<Run>();
	const people: Header['people'] = [];
	for (const role of [...roles].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
		const found = nameAbove(
			role,
			others.filter((run) => !used.has(run))
		);
		for (const run of found.used) used.add(run);
		people.push({ role: role.text, name: found.name });
	}

	// Match block and first row: each bold value belongs to the nearest label row above it (or on
	// its own line), and within that row to the nearest label to its left. A value starts at its
	// label and wraps line by line; bold text further down (the item titles) is not part of it.
	const values = new Map<string, Map<number, Run[]>>();
	const reached = new Map<Run, number>();
	for (const run of [...others].sort((a, b) => a.y - b.y)) {
		if (!run.bold || used.has(run)) continue;
		const above = labels.filter((label) => label.y <= run.y + SAME_LINE);
		if (above.length === 0) continue;
		const rowY = Math.max(...above.map((label) => label.y));
		const row = above.filter((label) => Math.abs(label.y - rowY) <= SAME_LINE);
		const left = row.filter((label) => label.x0 <= run.x0 + 4).sort((a, b) => b.x0 - a.x0)[0];
		if (!left) continue;
		if (run.y - (reached.get(left) ?? left.y) > 1.8 * run.size + SAME_LINE) continue;
		reached.set(left, run.y);
		const field = fieldOf.get(left)!;
		const rowIndex = rowIndexOf(labels, left);
		const byRow = values.get(field) ?? new Map<number, Run[]>();
		byRow.set(rowIndex, [...(byRow.get(rowIndex) ?? []), run]);
		values.set(field, byRow);
	}

	// The winter team form prints the match block twice: the first copy counts.
	const fields: Record<string, string> = {};
	for (const [field, byRow] of values) {
		const first = Math.min(...byRow.keys());
		fields[field] = text(byRow.get(first) ?? []);
	}
	return { fields, people };
}

// --- Free text ---------------------------------------------------------------------------------

function readNote(lines: Line[], noteIndex: number): string | null {
	let start = noteIndex + 1;
	// The heading continues over lines in capitals ("(GRAAG IN ELK GEVAL ...)").
	while (start < lines.length && !/[a-z]/.test(lines[start].text)) start += 1;

	const kept: Line[] = [];
	for (let i = start; i < lines.length; i += 1) {
		// The footer "1 / 2": the last line of its page, so the next one is a long way further down.
		const lastOfPage = i + 1 === lines.length || lines[i + 1].y - lines[i].y > PAGE_JUMP;
		if (lastOfPage && PAGE_NUMBER.test(lines[i].text)) continue;
		const key = compact(lines[i].text);
		if (key.includes('contactgehadmetdescheidsrechter')) {
			// The two unscored yes/no questions of the oldest team forms, and their answers.
			while (i + 1 < lines.length && ['ja', 'nee'].includes(compact(lines[i + 1].text))) i += 1;
			continue;
		}
		kept.push(lines[i]);
	}
	if (kept.length === 0) return null;

	let note = kept[0].text;
	for (let i = 1; i < kept.length; i += 1) {
		const gap = kept[i].y - kept[i - 1].y;
		note += (gap > 1.9 * kept[i].runs[0].size ? '\n' : ' ') + kept[i].text;
	}
	note = note.trim();
	return note === '' ? null : note;
}

// --- The form ----------------------------------------------------------------------------------

function parseAuthor(
	kind: FormKind,
	filledBy: string | undefined
): ParsedForm['author'] & { warning?: string } {
	if (!filledBy) throw new FormError('missing_field', 'The form has no "Ingevuld door"');
	if (kind === 'team') {
		const key = compact(filledBy);
		if (key === 'thuisploeg') return { name: null, role: null, side: 'home' };
		if (key === 'bezoekendeploeg' || key === 'uitploeg') {
			return { name: null, role: null, side: 'away' };
		}
		throw new FormError('missing_field', 'A team form must be filled in by the home or away team');
	}
	const withRole = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(filledBy);
	if (withRole && withRole[1]) return { name: withRole[1].trim(), role: withRole[2].trim(), side: null };
	return { name: filledBy.trim(), role: null, side: null, warning: 'author_role_missing' };
}

function requireDate(value: string | undefined, label: string): string {
	if (!value) throw new FormError('missing_field', `The form has no "${label}"`);
	if (!parseDutchDateTime(value)) {
		throw new FormError('invalid_date', `"${label}" is not a date and time: ${value}`);
	}
	return value.trim();
}

/** Parses the text items of a feedback form. Never throws: a form that is not known is an error. */
export function parseItems(items: TextItem[]): ParseResult {
	try {
		return { ok: true, form: readForm(items) };
	} catch (error) {
		if (error instanceof FormError) {
			return { ok: false, error: { code: error.code, message: error.message } };
		}
		throw error;
	}
}

function readForm(items: TextItem[]): ParsedForm {
	const runs = toRuns(items);
	const lines = toLines(runs);

	const headings = lines
		.map((line, index) => (compact(line.text).startsWith('beoordeling') ? index : -1))
		.filter((index) => index >= 0);
	if (headings.length === 0) {
		throw new FormError('unknown_form', 'No "BEOORDELING" block found: not a feedback form');
	}

	const kind = kindFromTitle(lines.slice(0, 6).map((line) => line.text).join(' '));
	if (!kind) throw new FormError('unknown_form', 'The title is not a known feedback form');

	const noteIndex = lines.findIndex(
		(line, index) =>
			index > headings[0] && NOTE_HEADINGS.some((heading) => compact(line.text).startsWith(heading))
	);
	const blocks = readBlocks(lines, headings, noteIndex >= 0 ? noteIndex : lines.length);

	const template = blocks[0].template;
	if (blocks.some((block) => block.template !== template)) {
		throw new FormError('mixed_templates', 'The options of the form come from different templates');
	}
	const expected = expectedItems(kind, template);
	const found = blocks.map((block) => block.item);
	if (
		found.length !== expected.length ||
		new Set(found).size !== found.length ||
		!expected.every((item) => found.includes(item))
	) {
		throw new FormError(
			'item_set_mismatch',
			`A ${kind} form on template ${template} has items ${expected.join(', ')}, found ${found.join(', ')}`
		);
	}

	const headerRuns = runs.filter((run) => run.y < lines[headings[0]].y - SAME_LINE);
	const header = readHeader(headerRuns);
	const fields = header.fields;
	const warnings: string[] = [];

	const author = parseAuthor(kind, fields.filledBy);
	if (author.warning) warnings.push(author.warning);
	if (!fields.home || !fields.away) {
		throw new FormError('missing_field', 'The form has no home or away team');
	}
	const startLocal = requireDate(fields.start, 'Startdatum');
	const submittedAtLocal = fields.submittedAt ? requireDate(fields.submittedAt, 'Doorgestuurd op') : null;
	if (!fields.klasse) warnings.push('klasse_missing');

	const ordered = expected.map((code) => ({
		code,
		score: blocks.find((block) => block.item === code)!.score
	}));
	const { scaleMax, formVersion } = TEMPLATES[template];
	const grade = gradeOf(
		ordered.map((entry) => entry.score),
		scaleMax
	);

	return {
		schemaVersion: PARSED_FORM_VERSION,
		kind,
		template,
		formVersion,
		scaleMax,
		author: { name: author.name, role: author.role, side: author.side },
		submittedAtLocal,
		subjectName: fields.subject || null,
		match: {
			home: fields.home,
			away: fields.away,
			startLocal,
			address: fields.address || null,
			klasse: fields.klasse || null,
			poule: fields.poule || null,
			accommodation: fields.accommodation || null,
			result: fields.result || null
		},
		people: header.people,
		items: ordered,
		...grade,
		note: noteIndex >= 0 ? readNote(lines, noteIndex) : null,
		warnings
	};
}

/** Reads a PDF file: the text layer, then the form. A file that cannot be read is an error too. */
export async function parsePdf(bytes: Uint8Array): Promise<ParseResult> {
	try {
		const { items } = await extractTextItems(bytes);
		return parseItems(items);
	} catch (error) {
		if (error instanceof PdfReadError) {
			return { ok: false, error: { code: error.code, message: error.message } };
		}
		throw error;
	}
}
