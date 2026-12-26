// Builds synthetic RefAssist-style feedback PDFs for tests, laid out the way docs/FORMS.md describes
// the real ones: a title, a first row with bold labels above bold values, a match block with regular
// labels beside bold values, a people block (bold name above a regular role label), a bold item title
// above each "BEOORDELING <ITEM>" block with the options in cells (the selected one in bold), free
// text, and a page number at the foot of every page. Every name here is fictional. No real file is
// ever read.

import {
	expectedItems,
	TEMPLATES,
	type FormKind,
	type ItemCode,
	type TemplateId
} from '../../src/lib/server/import/pdf/forms';
import { buildPdf, textWidth, type PdfPage, type PdfText } from './pdf';

export interface FormOptions {
	kind: FormKind;
	template: TemplateId;
	/** Selected score per item, in the order of the form. Default: the middle option everywhere. */
	scores?: number[];
	/** Name of the person who filled the form in (not used on a team form). */
	author?: string;
	/** Slot of the author on the match, e.g. 'Scheidsrechter-2' (default depends on the kind). */
	role?: string;
	/** Team forms: who filled the form in. */
	side?: 'home' | 'away';
	/** dd-mm-yyyy hh:mm. null leaves the "Doorgestuurd op" column out (oldest forms). */
	submitted?: string | null;
	subject?: string;
	home?: string;
	away?: string;
	start?: string;
	address?: string;
	klasse?: string;
	poule?: string;
	accommodation?: string;
	result?: string | null;
	/** Names in the people block; null leaves the block out and prints the match block twice. */
	people?: {
		umpire1: string;
		umpire2: string;
		/** null prints "Niet gepubliceerd". */
		coach: string | null;
		extra?: Array<{ role: string; name: string | null }>;
	} | null;
	note?: string | null;
	/** Add the two unscored yes/no questions of the oldest team forms. */
	contactQuestions?: boolean;
	/** 'line': one text item per line (default). 'word': one item per word. */
	granularity?: 'line' | 'word';
	/** Leave an item without a selected option. */
	unanswered?: ItemCode;
	/** Select two options for this item. */
	doubleAnswered?: ItemCode;
	/** Print this text for the highest option instead of the one in TEMPLATES. */
	topOptionText?: string;
	/** Replace the second title line (for an unknown form). */
	titleLine2?: string;
	/** Print the first row's labels in the regular font instead of bold. */
	regularFirstRow?: boolean;
}

const ITEM_TITLE: Record<ItemCode, string> = {
	wedstrijdmanagement: 'WEDSTRIJDMANAGEMENT',
	toepassing_spelregels: 'TOEPASSING SPELREGELS',
	persoonlijkheid: 'PERSOONLIJKHEID',
	samenwerken: 'SAMENWERKEN',
	positionering: 'POSITIONERING',
	algeheel_beeld: 'ALGEHEEL BEELD'
};

const TITLE_LINE_2: Record<FormKind, string> = {
	self: 'door scheidsrechter zelf',
	partner: 'door collega scheidsrechter',
	coach: 'door scheidsrechterscoach',
	team: 'door teambegeleiding'
};

const DEFAULT_ROLE: Record<FormKind, string> = {
	self: 'Scheidsrechter-2',
	partner: 'Scheidsrechter-1',
	coach: 'Scheidscoach-1',
	team: ''
};

const COLUMNS = [30, 221, 412];
const COLUMN_WIDTH = 170;
const BOTTOM = 790;
const TOP = 50;

/** A name that is long enough to wrap in a header column, for the wrapping tests. */
export const LONG_NAME = 'Testvoornaam Testachternaam-Dubbelnaam van der Testenhuizen';

export const FORM_DEFAULTS = {
	author: 'Test Umpire',
	subject: 'Test Umpire',
	home: 'Test HC Alpha JO14-1',
	away: 'Test HC Beta JO14-2',
	start: '13-09-2026 10:30',
	address: 'Testlaan 1 - 1234 AB Testdorp',
	klasse: 'Jongens O14 - Topklasse',
	poule: 'A',
	accommodation: 'Test Sportpark [veld 2]',
	result: '2-1',
	submitted: '14-09-2026 09:05'
} as const;

class Canvas {
	pages: PdfPage[] = [{ texts: [] }];
	y = TOP;

	constructor(private readonly granularity: 'line' | 'word') {}

	private get page(): PdfPage {
		return this.pages[this.pages.length - 1];
	}

	ensure(height: number): void {
		if (this.y + height > BOTTOM) {
			this.pages.push({ texts: [] });
			this.y = TOP;
		}
	}

	put(x: number, y: number, text: string, bold = false, size = 10): void {
		if (this.granularity === 'line') {
			this.page.texts.push({ x, y, text, bold, size });
			return;
		}
		let cursor = x;
		for (const word of text.split(' ')) {
			if (word === '') continue;
			this.page.texts.push({ x: cursor, y, text: word, bold, size });
			cursor += textWidth(`${word} `, size, bold);
		}
	}
}

/** Splits text into lines that fit a width. */
function wrap(text: string, width: number, bold = false, size = 10): string[] {
	const lines: string[] = [];
	let current = '';
	for (const word of text.split(' ')) {
		const candidate = current === '' ? word : `${current} ${word}`;
		if (current !== '' && textWidth(candidate, size, bold) > width) {
			lines.push(current);
			current = word;
		} else {
			current = candidate;
		}
	}
	if (current !== '') lines.push(current);
	return lines;
}

/** Where the two label and value pairs of a match block row stand. */
const MATCH_COLUMNS = [
	{ label: 22, value: 124, width: 195 },
	{ label: 328, value: 415, width: 165 }
];

/** A row of the match block: regular labels with their bold values beside them; values wrap down. */
function labelRow(
	canvas: Canvas,
	cells: Array<{ label: string; value: string | null | undefined }>
): void {
	const wrapped = cells.map((cell, index) =>
		wrap(cell.value ?? '', MATCH_COLUMNS[index].width, true)
	);
	const height = Math.max(1, ...wrapped.map((lines) => lines.length)) * 12 + 6;
	canvas.ensure(height);
	cells.forEach((cell, index) => {
		canvas.put(MATCH_COLUMNS[index].label, canvas.y, cell.label, false, 9);
		wrapped[index].forEach((line, lineIndex) =>
			canvas.put(MATCH_COLUMNS[index].value, canvas.y + lineIndex * 12, line, true)
		);
	});
	canvas.y += height;
}

function matchBlock(canvas: Canvas, o: FormOptions): void {
	const f = { ...FORM_DEFAULTS, ...definedOnly(o) };
	labelRow(canvas, [
		{ label: 'Thuis ploeg', value: f.home },
		{ label: 'Uit ploeg', value: f.away }
	]);
	labelRow(canvas, [
		{ label: 'Startdatum', value: f.start },
		{ label: 'Adres', value: f.address }
	]);
	labelRow(canvas, [
		{ label: 'Klasse', value: f.klasse },
		{ label: 'Poule', value: f.poule }
	]);
	labelRow(canvas, [
		{ label: 'Accommodatie', value: f.accommodation },
		{ label: 'Resultaat', value: o.result === null ? null : f.result }
	]);
}

function definedOnly<T extends object>(value: T): Partial<T> {
	return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function peopleBlock(canvas: Canvas, people: NonNullable<FormOptions['people']>): void {
	const rows: Array<{ role: string; name: string | null }> = [
		{ role: 'Scheidsrechter 1', name: people.umpire1 },
		{ role: 'Scheidsrechter 2', name: people.umpire2 },
		{ role: 'Scheidscoach', name: people.coach },
		...(people.extra ?? [])
	];
	for (const row of rows) {
		const lines =
			row.name === null ? ['Niet gepubliceerd'] : wrap(row.name, COLUMN_WIDTH * 2, true);
		const height = lines.length * 12 + 12 + 8;
		canvas.ensure(height);
		lines.forEach((line, index) =>
			canvas.put(COLUMNS[0], canvas.y + index * 12, line, row.name !== null)
		);
		canvas.put(COLUMNS[0], canvas.y + lines.length * 12, row.role, false, 8);
		canvas.y += height;
	}
}

function itemBlock(
	canvas: Canvas,
	item: ItemCode,
	template: TemplateId,
	selected: number[],
	statement: string,
	topOptionText?: string
): void {
	const title = ITEM_TITLE[item];
	const top = TEMPLATES[template].scaleMax;
	const options = TEMPLATES[template].options.map((option) =>
		option.score === top && topOptionText ? { ...option, text: topOptionText } : option
	);
	// T1: one row of three cells. T2 and T3: a grid, 3 cells then 2 (docs/FORMS.md).
	const positions =
		template === 'T1'
			? [
					[30, 0],
					[221, 0],
					[387, 0]
				]
			: [
					[30, 0],
					[221, 0],
					[412, 0],
					[30, 1],
					[221, 1]
				];
	const cellWidth = 150;
	const wrapped = options.map((option) => wrap(option.text, cellWidth));
	const rowHeight = Math.max(...wrapped.map((lines) => lines.length)) * 12 + 10;
	const rows = template === 'T1' ? 1 : 2;
	canvas.ensure(52 + rows * rowHeight);

	canvas.put(30, canvas.y, `${title.charAt(0)}${title.slice(1).toLowerCase()}:`, true, 9);
	canvas.y += 12;
	canvas.put(30, canvas.y, statement, false, 9);
	canvas.y += 16;
	canvas.put(30, canvas.y, `BEOORDELING ${title}`, true, 9);
	canvas.y += 14;
	options.forEach((option, index) => {
		const [x, row] = positions[index];
		const bold = selected.includes(option.score);
		wrapped[index].forEach((line, lineIndex) =>
			canvas.put(x, canvas.y + row * rowHeight + lineIndex * 12, line, bold)
		);
	});
	canvas.y += rows * rowHeight + 10;
}

/** The PDF for one feedback form. */
export function buildFormPdf(options: FormOptions): Buffer {
	const o = options;
	const f = { ...FORM_DEFAULTS, ...definedOnly(o) };
	const canvas = new Canvas(o.granularity ?? 'line');
	const items = expectedItems(o.kind, o.template);
	const scores = o.scores ?? items.map(() => (o.template === 'T1' ? 2 : 3));

	canvas.put(30, canvas.y, 'Evaluatie scheidsrechter', true, 16);
	canvas.y += 20;
	canvas.put(30, canvas.y, o.titleLine2 ?? TITLE_LINE_2[o.kind], false, 12);
	canvas.y += 30;

	// First row: who filled it in, when it was sent, who it is about.
	const filledBy =
		o.kind === 'team'
			? o.side === 'away'
				? 'Bezoekende ploeg'
				: 'Thuisploeg'
			: `${f.author} [${o.role ?? DEFAULT_ROLE[o.kind]}]`;
	const first: Array<{ label: string; value: string | null }> = [
		{ label: 'INGEVULD DOOR', value: filledBy }
	];
	if (o.submitted !== null) first.push({ label: 'DOORGESTUURD OP', value: f.submitted });
	first.push({ label: 'GAAT OVER', value: f.subject });
	// The columns are fixed: with the middle column missing, the third one stays at the right.
	const row = first.map((cell, index) => ({
		...cell,
		x: o.submitted === null && index === 1 ? COLUMNS[2] : COLUMNS[index]
	}));
	const wrapped = row.map((cell) => wrap(cell.value ?? '', COLUMN_WIDTH, true));
	const height = 14 + Math.max(...wrapped.map((lines) => lines.length)) * 12 + 8;
	canvas.ensure(height);
	row.forEach((cell, index) => {
		canvas.put(cell.x, canvas.y, cell.label, !o.regularFirstRow, 9);
		wrapped[index].forEach((line, lineIndex) =>
			canvas.put(cell.x, canvas.y + 14 + lineIndex * 12, line, true)
		);
	});
	canvas.y += height;

	matchBlock(canvas, o);
	if (o.people === null) {
		// The winter team variant: no people block, the match block once more.
		matchBlock(canvas, o);
	} else {
		peopleBlock(
			canvas,
			o.people ?? { umpire1: 'Test Collega One', umpire2: f.author, coach: null }
		);
	}

	items.forEach((item, index) => {
		const selected =
			item === o.unanswered
				? []
				: item === o.doubleAnswered
					? [scores[index], scores[index] === 1 ? 2 : 1]
					: [scores[index]];
		itemBlock(
			canvas,
			item,
			o.template,
			selected,
			o.kind === 'self'
				? 'Ik begeleid de wedstrijd proactief, met acceptatie voor beslissingen.'
				: 'De scheidsrechter begeleidt de wedstrijd proactief, met acceptatie voor beslissingen.',
			o.topOptionText
		);
	});

	canvas.ensure(60);
	canvas.put(30, canvas.y, 'EVENTUELE NADERE TOELICHTING', true, 9);
	canvas.y += 12;
	canvas.put(30, canvas.y, '(GRAAG IN ELK GEVAL EEN TOELICHTING TOEVOEGEN)', false, 8);
	canvas.y += 16;
	if (o.note) {
		for (const paragraph of o.note.split('\n')) {
			for (const line of wrap(paragraph, 520)) {
				canvas.ensure(14);
				canvas.put(30, canvas.y, line);
				canvas.y += 13;
			}
			canvas.y += 12;
		}
	}
	if (o.contactQuestions) {
		for (const when of ['voor aanvang van de wedstrijd', 'na afloop']) {
			canvas.ensure(30);
			canvas.put(
				30,
				canvas.y,
				`Heb je (kort) ${when} contact gehad met de scheidsrechter?`,
				false,
				9
			);
			canvas.put(430, canvas.y, 'Ja', true, 9);
			canvas.put(470, canvas.y, 'Nee', false, 9);
			canvas.y += 20;
		}
	}
	canvas.pages.forEach((page, index) =>
		page.texts.push({
			x: 290,
			y: BOTTOM + 30,
			text: `${index + 1} / ${canvas.pages.length}`,
			bold: false,
			size: 9
		})
	);
	return buildPdf(canvas.pages);
}

/** A PDF with the given texts on one page, for tests of the layout code. */
export function buildTextPdf(texts: PdfText[]): Buffer {
	return buildPdf([{ texts }]);
}
