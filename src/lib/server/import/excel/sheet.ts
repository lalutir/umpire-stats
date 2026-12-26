// From a read workbook to raw rows, and from a raw row to a typed row (docs/IMPORT.md, EXCEL-LAYOUT.md).
//
// extractRows walks the data sheets (Nationaal, Internationaal) and keeps every non-empty row as a
// raw row: the header, season rows, match rows, rows that cannot be imported (with a code) and
// every row of the Totaal sheets. A season row (2024/2025 becomes 2024-2025) switches the season of
// the rows below it. A match row has a numeric '#' or a partner name; two rows with the same '#'
// are two matches (n = 1, 2), so the key is excel:<scope>:<season>:<seq>:<n>. A missing header
// label refuses the whole upload and names the label: a moved or renamed column must not silently
// shift grades into the wrong source.
//
// typeRow turns a stored match row into what the importer needs: partner, cards, grades with their
// form data, the legacy overall grade and the international fields. It works from the raw row
// alone, so a stored row can be typed again at any time.

import type { MatchScope } from '../../../enums';
import { cleanName } from '../../../names';
import { ExcelUploadError } from '../xlsx/errors';
import {
	columnName,
	type XlsxCell,
	type XlsxRow,
	type XlsxSheet,
	type XlsxWorkbook
} from '../xlsx/read';
import { parseGradeCell, SHEET_GRADE_SOURCES, type GradeCell } from './grades';
import {
	EXCEL_FIELDS,
	type ExcelField,
	type RawCell,
	type RawExcelRow,
	type RawMatchRow,
	type TypedRow
} from './types';

export const DATA_SHEETS: ReadonlyArray<{ name: string; scope: MatchScope }> = [
	{ name: 'Nationaal', scope: 'national' },
	{ name: 'Internationaal', scope: 'international' }
];

/** Header texts (lower case, single spaces) and the field they mean. */
const HEADER_ALIASES: Record<string, ExcelField> = {
	'#': 'seq',
	nr: 'seq',
	'nr.': 'seq',
	nummer: 'seq',
	cijfer: 'cijfer',
	zelf: 'self',
	collega: 'partner',
	scheidsrechterscoach: 'coach',
	coach: 'coach',
	thuisploeg: 'home_team',
	uitploeg: 'away_team',
	bezoekende: 'away_team',
	'groene kaarten': 'green',
	'gele kaarten': 'yellow',
	'rode kaarten': 'red',
	collega2: 'partnerName',
	country1: 'country1',
	country2: 'country2',
	competition: 'competition',
	competitie: 'competition',
	category: 'category',
	categorie: 'category'
};

/** Fields only the international sheet has. */
const INTERNATIONAL_ONLY: readonly ExcelField[] = ['country1', 'country2', 'competition', 'category'];

/** Fields every data sheet needs; the international sheet needs the international-only ones as well. */
const REQUIRED: Record<MatchScope, readonly ExcelField[]> = {
	national: EXCEL_FIELDS.filter((field) => !INTERNATIONAL_ONLY.includes(field)),
	international: EXCEL_FIELDS
};

/** The label as the sheet shows it, for the message that names a missing column. */
const FIELD_LABEL: Record<ExcelField, string> = {
	seq: '#',
	cijfer: 'Cijfer',
	self: 'Zelf',
	partner: 'Collega',
	coach: 'Scheidsrechterscoach',
	home_team: 'Thuisploeg',
	away_team: 'Uitploeg',
	green: 'Groene kaarten',
	yellow: 'Gele kaarten',
	red: 'Rode kaarten',
	partnerName: 'Collega2',
	country1: 'Country1',
	country2: 'Country2',
	competition: 'Competition',
	category: 'Category'
};

const MAX_CARDS = 50;
/** The largest '#' that is read as a match number; a sheet has at most MAX_XLSX_ROWS rows. */
const MAX_SEQ = 100_000;
const HEADER_SEARCH_ROWS = 10;

function labelKey(value: unknown): string {
	return typeof value === 'string' ? cleanName(value).toLowerCase() : '';
}

function toRaw(cell: XlsxCell): RawCell {
	const raw: RawCell = { c: columnName(cell.col), v: cell.value, f: cell.formula };
	if (cell.error) raw.e = cell.error;
	return raw;
}

function findSheet(workbook: XlsxWorkbook, name: string): XlsxSheet | undefined {
	return workbook.sheets.find((sheet) => cleanName(sheet.name).toLowerCase() === name.toLowerCase());
}

interface Header {
	rowNo: number;
	columns: Partial<Record<ExcelField, string>>;
}

function findHeader(sheet: XlsxSheet, scope: MatchScope): Header {
	for (const row of sheet.rows.filter((entry) => entry.rowNo <= HEADER_SEARCH_ROWS)) {
		const columns: Partial<Record<ExcelField, string>> = {};
		for (const cell of row.cells) {
			const field = HEADER_ALIASES[labelKey(cell.value)];
			if (field && !columns[field]) columns[field] = columnName(cell.col);
		}
		if (Object.keys(columns).length < 3) continue;
		const missing = REQUIRED[scope].find((field) => !columns[field]);
		if (missing) throw new ExcelUploadError('missing_column', `${sheet.name}: ${FIELD_LABEL[missing]}`);
		return { rowNo: row.rowNo, columns };
	}
	throw new ExcelUploadError('missing_column', `${sheet.name}: ${FIELD_LABEL.seq}`);
}

/** '2024/2025' is the season 2024-2025; '2024/2026' is a season row that cannot be read. */
function readSeasonLabel(value: string): { label: string } | { bad: true } | null {
	const match = /^\s*(\d{4})\s*[/\u2013-]\s*(\d{4})\s*$/.exec(value);
	if (!match) return null;
	return Number(match[2]) === Number(match[1]) + 1
		? { label: `${match[1]}-${match[2]}` }
		: { bad: true };
}

function textOf(value: unknown): string {
	if (typeof value === 'string') return cleanName(value);
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	return '';
}

/** The partner as written, or null: an empty cell and the pivot's '(blank)' are no partner. */
function partnerOf(value: unknown): string | null {
	const text = textOf(value);
	return text === '' || text.toLowerCase() === '(blank)' ? null : text;
}

function cellAt(row: XlsxRow, letter: string | undefined): XlsxCell | undefined {
	if (!letter) return undefined;
	return row.cells.find((cell) => columnName(cell.col) === letter);
}

export function structuralKey(scopeOrSheet: string, kind: string, rowNo: number): string {
	return `excel:${scopeOrSheet}:${kind}:${rowNo}`;
}

function extractDataSheet(sheet: XlsxSheet, scope: MatchScope): RawExcelRow[] {
	const header = findHeader(sheet, scope);
	const out: RawExcelRow[] = [];
	let season: string | null = null;
	const positions = new Map<string, number>();
	const seqCounts = new Map<string, number>();

	for (const row of sheet.rows) {
		const base = { version: 1 as const, sheet: sheet.name, sheetRow: row.rowNo, cells: row.cells.map(toRaw) };
		if (row.rowNo <= header.rowNo) {
			out.push({ ...base, kind: 'header', scope });
			continue;
		}
		const seqValue = cellAt(row, header.columns.seq)?.value;
		const asSeason = typeof seqValue === 'string' ? readSeasonLabel(seqValue) : null;
		if (asSeason) {
			if ('bad' in asSeason) {
				season = null;
				out.push({ ...base, kind: 'failed', scope, season: null, code: 'bad_season' });
			} else {
				season = asSeason.label;
				out.push({ ...base, kind: 'season', scope, season });
			}
			continue;
		}

		const partner = partnerOf(cellAt(row, header.columns.partnerName)?.value);
		const numericSeq = typeof seqValue === 'number' && Number.isFinite(seqValue);
		if (!numericSeq && partner === null) {
			out.push({ ...base, kind: 'failed', scope, season, code: 'not_a_match_row' });
			continue;
		}
		if (season === null) {
			out.push({ ...base, kind: 'failed', scope, season: null, code: 'no_season' });
			continue;
		}
		if (
			numericSeq &&
			(!Number.isInteger(seqValue) || (seqValue as number) < 1 || (seqValue as number) > MAX_SEQ)
		) {
			out.push({ ...base, kind: 'failed', scope, season, code: 'bad_seq' });
			continue;
		}

		const position = (positions.get(season) ?? 0) + 1;
		const seq = numericSeq ? (seqValue as number) : position;
		const seqKey = `${season}|${seq}`;
		const n = (seqCounts.get(seqKey) ?? 0) + 1;
		const matchRow: RawMatchRow = {
			...base,
			kind: 'match',
			scope,
			season,
			seq,
			n,
			externalId: `excel:${scope}:${season}:${seq}:${n}`,
			columns: header.columns
		};
		if (!hasContent(matchRow)) {
			out.push({ ...base, kind: 'failed', scope, season, code: 'no_content' });
			continue;
		}
		positions.set(season, position);
		seqCounts.set(seqKey, n);
		out.push(matchRow);
	}
	return out;
}

/** Does the row carry anything besides its number: a partner, a grade, a card or an international field? */
function hasContent(raw: RawMatchRow): boolean {
	return EXCEL_FIELDS.some((field) => {
		if (field === 'seq') return false;
		const cell = rawCellOf(raw, field);
		if (!cell) return false;
		if (field === 'partnerName') return partnerOf(cell.v) !== null;
		return cell.f !== null || (cell.v !== null && textOf(cell.v) !== '') || typeof cell.v === 'number';
	});
}

/** The cell of a field in a stored match row, or null when the row has none. */
export function rawCellOf(raw: RawMatchRow, field: ExcelField): RawCell | null {
	const letter = raw.columns[field];
	if (!letter) return null;
	return raw.cells.find((cell) => cell.c === letter) ?? null;
}

/**
 * Rows of the data sheets and of every Totaal sheet. Either data sheet may be left out: what was
 * imported from it before stays as it is. Throws ExcelUploadError when both are missing, or when a
 * sheet that is there lacks a header label: nothing is imported from a workbook the importer cannot
 * read with certainty.
 */
export function extractRows(workbook: XlsxWorkbook): RawExcelRow[] {
	const rows: RawExcelRow[] = [];
	let dataSheets = 0;
	for (const { name, scope } of DATA_SHEETS) {
		const sheet = findSheet(workbook, name);
		if (!sheet) continue;
		dataSheets += 1;
		rows.push(...extractDataSheet(sheet, scope));
	}
	if (dataSheets === 0) throw new ExcelUploadError('missing_sheet');
	for (const sheet of workbook.sheets) {
		if (!/^totaal/i.test(cleanName(sheet.name))) continue;
		for (const row of sheet.rows) {
			rows.push({
				version: 1,
				kind: 'totals',
				sheet: sheet.name,
				sheetRow: row.rowNo,
				scope: null,
				cells: row.cells.map(toRaw)
			});
		}
	}
	if (!rows.some((row) => row.kind === 'match')) throw new ExcelUploadError('no_rows');
	return rows;
}

/** The source key stored with an import row: the external id of a match row, a position for the others. */
export function sourceKeyOf(raw: RawExcelRow): string {
	if (raw.kind === 'match') return raw.externalId;
	if (raw.kind === 'totals') return structuralKey(raw.sheet, 'totals', raw.sheetRow);
	return structuralKey(raw.scope ?? raw.sheet, raw.kind, raw.sheetRow);
}

// --- Typing --------------------------------------------------------------------------------------

function cardOf(cell: RawCell | null, color: string, flags: string[]): number | null {
	if (!cell || (cell.v === null && cell.f === null)) {
		flags.push(`cards_missing:${color}`);
		return null;
	}
	const value = cell.v;
	if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_CARDS) {
		return value;
	}
	flags.push(`cards_invalid:${color}`);
	return null;
}

function gradeCell(cell: RawCell | null): GradeCell | null {
	return cell ? { value: cell.v, formula: cell.f, error: cell.e ?? null } : null;
}

/** A sheet's Cijfer and a typed one that the component grades do not reproduce differ by more than this. */
const REPRODUCIBLE = 0.05;

export function typeRow(raw: RawMatchRow): TypedRow {
	const flags: string[] = [];

	const grades: TypedRow['grades'] = {};
	for (const source of SHEET_GRADE_SOURCES) {
		const result = parseGradeCell(source, gradeCell(rawCellOf(raw, source)));
		if (result.grade) grades[source] = result.grade;
		for (const flag of result.flags) flags.push(`${flag}:${source}`);
	}

	const cards = {
		green: cardOf(rawCellOf(raw, 'green'), 'green', flags),
		yellow: cardOf(rawCellOf(raw, 'yellow'), 'yellow', flags),
		red: cardOf(rawCellOf(raw, 'red'), 'red', flags)
	};

	const cijfer = rawCellOf(raw, 'cijfer');
	let legacy: number | null = null;
	const legacyTyped = !!cijfer && cijfer.f === null && cijfer.v !== null;
	if (cijfer && (cijfer.v !== null || cijfer.f !== null)) {
		const value = cijfer.v;
		if (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 10) {
			legacy = value;
		} else if (value !== null) {
			flags.push('cijfer_invalid');
		}
	}
	const scores = Object.values(grades).map((grade) => grade.score10);
	if (
		raw.scope === 'national' &&
		legacyTyped &&
		legacy !== null &&
		scores.length > 0 &&
		Math.abs(legacy - scores.reduce((sum, score) => sum + score, 0) / scores.length) > REPRODUCIBLE
	) {
		// EXCEL-LAYOUT.md: a constant typed over a formula. The value is imported as it stands.
		flags.push('cijfer_not_reproducible');
	}

	const text = (field: ExcelField): string | null => textOf(rawCellOf(raw, field)?.v) || null;
	return {
		scope: raw.scope,
		season: raw.season,
		seq: raw.seq,
		n: raw.n,
		externalId: raw.externalId,
		sheet: raw.sheet,
		sheetRow: raw.sheetRow,
		partner: partnerOf(rawCellOf(raw, 'partnerName')?.v),
		cards,
		legacy,
		legacyTyped,
		grades,
		international:
			raw.scope === 'international'
				? {
						homeCountry: text('country1'),
						awayCountry: text('country2'),
						competition: text('competition'),
						category: text('category')
					}
				: null,
		flags
	};
}
