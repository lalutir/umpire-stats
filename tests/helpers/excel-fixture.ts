// Anonymised workbooks for the Excel importer tests, built in code (tests/helpers/xlsx.ts). Every
// partner name is fictional and the numbers are small enough to check by hand. The layout follows
// docs/EXCEL-LAYOUT.md: a header row, season rows (2024/2025) in column A, '#' restarting each
// season, formulas such as =9/1.2 in the grade columns, and the two Totaal sheets, one of which
// holds the hard-coded =AVERAGE(Nationaal!B3:B21).

import { buildXlsx, calc, formula, type CellInput, type CellSpec, type SheetInput } from './xlsx';

export const NATIONAL_HEADER: CellInput[] = [
	'#',
	'Cijfer',
	'Zelf',
	'Collega',
	'Scheidsrechterscoach',
	'Thuisploeg',
	'Uitploeg',
	'Statistieken',
	'Groene kaarten',
	'Gele kaarten',
	'Rode kaarten',
	'Collega2'
];
export const INTERNATIONAL_HEADER: CellInput[] = [
	...NATIONAL_HEADER,
	'Country1',
	'Country2',
	'Competition',
	'Category'
];

/** A grade or card value: a number, a formula text ('=9/1.2'), a text, or null for an empty cell. */
export type Value = number | string | null;

export interface RowSpec {
	/** The '#'. Null leaves the cell empty; undefined takes the next number of the season. */
	seq?: number | null;
	/** The Cijfer: undefined is =AVERAGE(C:G) of the row, a number is typed, null is empty. */
	cijfer?: Value;
	self?: Value;
	partnerGrade?: Value;
	coach?: Value;
	home?: Value;
	away?: Value;
	green?: Value;
	yellow?: Value;
	red?: Value;
	partner?: string | null;
	country1?: string | null;
	country2?: string | null;
	competition?: string | null;
	category?: string | null;
}

function cellOf(value: Value | undefined): CellInput {
	if (value === undefined || value === null) return null;
	if (typeof value === 'string' && value.startsWith('=')) return formula(value);
	return value;
}

/** Average of the numeric grades of a row, as the Cijfer formula would show it. */
function meanOf(...values: Array<Value | undefined>): number | null {
	const numbers = values
		.map((value) =>
			typeof value === 'number'
				? value
				: typeof value === 'string' && value.startsWith('=')
					? calc(value.slice(1))
					: null
		)
		.filter((value): value is number => value !== null);
	return numbers.length === 0
		? null
		: numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

/** Builds one data sheet row by row, so the row numbers of the formulas follow by themselves. */
export class DataSheet {
	readonly rows: Array<CellInput[] | null> = [];
	private nextSeq = 1;

	constructor(
		readonly name: 'Nationaal' | 'Internationaal',
		header: CellInput[]
	) {
		this.rows.push(header);
	}

	/** The number of the row the next call writes. */
	get nextRow(): number {
		return this.rows.length + 1;
	}

	season(label: string): this {
		this.rows.push([label]);
		this.nextSeq = 1;
		return this;
	}

	match(spec: RowSpec = {}): this {
		const row = this.nextRow;
		const seq = spec.seq === undefined ? this.nextSeq : spec.seq;
		if (spec.seq === undefined) this.nextSeq += 1;
		else if (spec.seq !== null) this.nextSeq = spec.seq + 1;

		let cijfer: CellInput;
		if (spec.cijfer === undefined) {
			const mean = meanOf(spec.self, spec.partnerGrade, spec.coach, spec.home, spec.away);
			const spec2: CellSpec = { f: `AVERAGE(C${row}:G${row})`, v: mean };
			cijfer = mean === null ? { f: spec2.f } : spec2;
		} else {
			cijfer = cellOf(spec.cijfer);
		}
		const cells: CellInput[] = [
			seq,
			cijfer,
			cellOf(spec.self),
			cellOf(spec.partnerGrade),
			cellOf(spec.coach),
			cellOf(spec.home),
			cellOf(spec.away),
			null,
			cellOf(spec.green),
			cellOf(spec.yellow),
			cellOf(spec.red),
			spec.partner ?? null
		];
		if (this.name === 'Internationaal') {
			cells.push(
				spec.country1 ?? null,
				spec.country2 ?? null,
				spec.competition ?? null,
				spec.category ?? null
			);
		}
		this.rows.push(cells);
		return this;
	}

	raw(cells: CellInput[] | null): this {
		this.rows.push(cells);
		return this;
	}

	toSheet(): SheetInput {
		return { name: this.name, rows: this.rows };
	}
}

export function nationalSheet(): DataSheet {
	return new DataSheet('Nationaal', NATIONAL_HEADER);
}
export function internationalSheet(): DataSheet {
	return new DataSheet('Internationaal', INTERNATIONAL_HEADER);
}

// --- The standard fixture -----------------------------------------------------------------------
//
// Nationaal: 2024/2025 in rows 3 to 22 (20 matches) and 2025/2026 in rows 24 to 27 (4 matches).
//   kind A, rows 3-10 (#1-#8):   self =9/1.2 (7.5), Collega 8
//   kind B, rows 11-18 (#9-#16): self =16/2 (8), coach =(5+4+4+4+4)/2.5 (8.4), home =12/1.5 (8)
//   kind C, rows 19-22 (#17-#20): self 6, Collega 7
//   kind D, rows 24-27 (#1-#4):   self 9, away =9/1.5 (6)
// Partners: Anna Test 9 matches (#1-#7 of 24/25, #1 and #2 of 25/26), Bram Voorbeeld 6 (#8-#12,
// #3 of 25/26), Chris Fictief 5 (#13-#17), Dana Proef 3 (#18-#20), Eva Nepnaam 1 (#4 of 25/26).
// Cards: green row 3 (1), row 4 (1), row 11 (2), row 24 (1); yellow rows 5, 12, 20; red row 24.
//
// Internationaal: 2025/2026 in rows 3 to 8, six matches; two rows are numbered 2.

/** Hand-computed numbers of the standard fixture (see the comment above for the derivation). */
export const EXPECTED = {
	national: {
		matches: 24,
		cards: { green: 5, yellow: 3, red: 1 },
		// self: 8 x 7.5 + 8 x 8 + 4 x 6 + 4 x 9 = 60 + 64 + 24 + 36 = 184 over 24 matches
		averages: {
			self: 184 / 24,
			// partner: 8 x 8 + 4 x 7 = 92 over 12 matches
			partner: 92 / 12,
			// coach: 8 x 8.4 = 67.2 over 8 matches
			coach: 8.4,
			home_team: 8,
			away_team: 6
		},
		// Cijfer = mean of the row's grades: A 7.75 (x8), B (8+8.4+8)/3 (x8), C 6.5 (x4), D 7.5 (x4)
		cijfer: (8 * 7.75 + 8 * (24.4 / 3) + 4 * 6.5 + 4 * 7.5) / 24,
		// The hard-coded range B3:B21 holds rows 3-21: A (x8), B (x8), and three of kind C.
		cijferRows3to21: (8 * 7.75 + 8 * (24.4 / 3) + 3 * 6.5) / 19,
		partners: {
			'Anna Test': 9,
			'Bram Voorbeeld': 6,
			'Chris Fictief': 5,
			'Dana Proef': 3,
			'Eva Nepnaam': 1
		}
	},
	international: {
		matches: 6,
		cards: { green: 1, yellow: 1, red: 0 },
		// Cijfer typed on every row: 7.4 on four rows (Master World Cup), 6 and 7 on the Friendlies.
		cijfer: (4 * 7.4 + 6 + 7) / 6,
		partners: { 'Anna Test': 2, 'Bram Voorbeeld': 1, 'Chris Fictief': 1, 'Dana Proef': 2 }
	}
} as const;

export function standardNational(): DataSheet {
	const sheet = nationalSheet().season('2024/2025');
	const partnerOf = (seq: number) =>
		seq <= 7
			? 'Anna Test'
			: seq <= 12
				? 'Bram Voorbeeld'
				: seq <= 17
					? 'Chris Fictief'
					: 'Dana Proef';
	for (let seq = 1; seq <= 20; seq += 1) {
		const row: RowSpec = { partner: partnerOf(seq) };
		if (seq <= 8) Object.assign(row, { self: '=9/1.2', partnerGrade: 8 });
		else if (seq <= 16)
			Object.assign(row, { self: '=16/2', coach: '=(5+4+4+4+4)/2.5', home: '=12/1.5' });
		else Object.assign(row, { self: 6, partnerGrade: 7 });
		// Cards: every card cell is filled in the sheet, with 0 when there were none.
		row.green = seq === 1 || seq === 2 ? 1 : seq === 9 ? 2 : 0;
		row.yellow = seq === 3 || seq === 10 || seq === 18 ? 1 : 0;
		row.red = 0;
		sheet.match(row);
	}
	sheet.season('2025/2026');
	const partners = ['Anna Test', 'Anna Test', 'Bram Voorbeeld', 'Eva Nepnaam'];
	partners.forEach((partner, index) => {
		sheet.match({
			partner,
			self: 9,
			away: '=9/1.5',
			green: index === 0 ? 1 : 0,
			yellow: 0,
			red: index === 0 ? 1 : 0
		});
	});
	return sheet;
}

export function standardInternational(): DataSheet {
	const common = { competition: 'Master World Cup', category: 'Mens O50', cijfer: 7.4 };
	return internationalSheet()
		.season('2025/2026')
		.match({
			...common,
			partner: 'Anna Test',
			self: 8,
			country1: 'Canada ',
			country2: 'Spain',
			green: 0,
			yellow: 0,
			red: 0
		})
		.match({
			...common,
			partner: 'Anna Test',
			self: '=(3+4+4+3)/2',
			country1: 'Canada',
			country2: 'Argentina',
			green: 1,
			yellow: 0,
			red: 0
		})
		.match({
			...common,
			seq: 2,
			partner: 'Bram Voorbeeld',
			country1: 'Spain',
			country2: 'Argentina',
			green: 0,
			yellow: 1,
			red: 0
		})
		.match({
			...common,
			seq: 3,
			partner: 'Chris Fictief',
			country1: 'Canada',
			country2: 'Spain',
			green: 0,
			yellow: 0,
			red: 0
		})
		.match({
			competition: 'Friendly',
			category: 'Ladies U18',
			cijfer: 6,
			seq: 4,
			partner: 'Dana Proef',
			country1: 'Wales',
			country2: 'Ireland',
			green: 0,
			yellow: 0,
			red: 0
		})
		.match({
			competition: 'Friendly',
			category: 'Ladies U18',
			cijfer: 7,
			seq: 5,
			partner: 'Dana Proef',
			country1: 'Wales',
			country2: 'Scotland',
			green: 0,
			yellow: 0,
			red: 0
		});
}

/** The Totaal sheets as the owner's: formulas over the data sheets, cached with what Excel showed. */
export function standardTotals(): SheetInput[] {
	const e = EXPECTED.national;
	const f = (text: string, value: number): CellSpec => ({ f: text, v: value });
	const national: SheetInput = {
		name: 'Totaal nationaal',
		rows: [
			['Totaal nationaal'],
			null,
			[null, 'Gemiddeld cijfer', f('AVERAGE(Nationaal!B3:B21)', e.cijferRows3to21)],
			[null, 'Zelf', f('AVERAGE(Nationaal!C3:C27)', e.averages.self)],
			[null, 'Collega', f('AVERAGE(Nationaal!D3:D27)', e.averages.partner)],
			[null, 'Scheidsrechterscoach', f('AVERAGE(Nationaal!E3:E27)', e.averages.coach)],
			[null, 'Thuisploeg', f('AVERAGE(Nationaal!F3:F27)', e.averages.home_team)],
			[null, 'Uitploeg', f('AVERAGE(Nationaal!G3:G27)', e.averages.away_team)],
			[null, 'Groene kaarten', f('SUM(Nationaal!I3:I27)', e.cards.green)],
			[null, 'Gele kaarten', f('SUM(Nationaal!J3:J27)', e.cards.yellow)],
			[null, 'Rode kaarten', f('SUM(Nationaal!K3:K27)', e.cards.red)],
			[null, 'Aantal wedstrijden', f('COUNT(Nationaal!B3:B27)', e.matches)],
			null,
			['Rijlabels', 'Aantal van Collega2'],
			['Anna Test', 9],
			['Bram Voorbeeld', 6],
			['Chris Fictief', 5],
			['Dana Proef', 3],
			['Eva Nepnaam', 1],
			['(blank)', 0],
			['Eindtotaal', 24]
		]
	};
	const i = EXPECTED.international;
	const international: SheetInput = {
		name: 'Totaal internationaal',
		rows: [
			['Totaal internationaal'],
			null,
			[null, 'Gemiddeld cijfer', f('AVERAGE(Internationaal!B3:B8)', i.cijfer)],
			[null, 'Groene kaarten', f('SUM(Internationaal!I3:I8)', i.cards.green)],
			[null, 'Gele kaarten', f('SUM(Internationaal!J3:J8)', i.cards.yellow)],
			[null, 'Rode kaarten', f('SUM(Internationaal!K3:K8)', i.cards.red)],
			[null, 'Aantal wedstrijden', f('COUNT(Internationaal!B3:B8)', i.matches)],
			null,
			['Rijlabels', 'Aantal van Collega2'],
			['Anna Test', 2],
			['Bram Voorbeeld', 1],
			['Chris Fictief', 1],
			['Dana Proef', 2],
			['Eindtotaal', 6]
		]
	};
	return [national, international];
}

export interface FixtureParts {
	national: DataSheet;
	international: DataSheet;
	totals: SheetInput[] | null;
}

export function standardParts(): FixtureParts {
	return {
		national: standardNational(),
		international: standardInternational(),
		totals: standardTotals()
	};
}

export function workbookOf(
	parts: FixtureParts,
	options?: Parameters<typeof buildXlsx>[1]
): Uint8Array {
	return buildXlsx(
		[parts.national.toSheet(), parts.international.toSheet(), ...(parts.totals ?? [])],
		options
	);
}

/** The standard workbook: 24 national and 6 international matches, with the Totaal sheets. */
export function standardWorkbook(options?: Parameters<typeof buildXlsx>[1]): Uint8Array {
	return workbookOf(standardParts(), options);
}

/**
 * A small workbook: national rows from a callback (the sheet starts at row 2, after the header)
 * and an empty international sheet, no Totaal sheets.
 */
export function smallWorkbook(
	fill: (sheet: DataSheet) => void,
	options?: { international?: (sheet: DataSheet) => void; totals?: SheetInput[] }
): Uint8Array {
	const national = nationalSheet();
	fill(national);
	const international = internationalSheet();
	options?.international?.(international);
	return workbookOf({ national, international, totals: options?.totals ?? null });
}
