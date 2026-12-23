// Reads an .xlsx workbook into plain data: per sheet, per row, per cell the cached value AND the
// formula text. The formula text matters: `=9/1.2` shows the raw points behind a grade of 7.5
// (docs/IMPORT.md). The ZIP container is read by ./zip.ts (bounded); the XML parts are read with
// saxes (a streaming parser: no DOM, no entity expansion, and a DOCTYPE is refused).
//
// What is handled: shared strings (also rich text; phonetic runs are skipped), inline strings,
// numbers, booleans, error values, formula cells with a number or a text result, shared formulas
// (the dependent cells get the master's formula shifted to their own position) and element names
// with any namespace prefix. External links are never followed; macro workbooks are refused.
//
// This is not a spreadsheet engine: formulas are not evaluated and styles, merged cells and number
// formats are ignored. A date typed in a cell arrives as its serial number.

import { SaxesParser } from 'saxes';
import {
	MAX_XLSX_BYTES,
	MAX_XLSX_CELL_CHARS,
	MAX_XLSX_COLUMNS,
	MAX_XLSX_ROWS
} from '../limits';
import { ExcelUploadError } from './errors';
import { openZip, type ZipArchive } from './zip';

export type CellValue = string | number | boolean | null;

export interface XlsxCell {
	/** 1-based column number (A is 1). */
	col: number;
	/** 'B3'. */
	ref: string;
	/** The cached value: what the sheet showed when it was saved. Null for an empty or error cell. */
	value: CellValue;
	/** The formula text with a leading '=', or null for a typed value. */
	formula: string | null;
	/** An error value such as '#DIV/0!' when the cell holds one. */
	error: string | null;
}

export interface XlsxRow {
	rowNo: number;
	/** Cells with a value, a formula or an error, in column order. */
	cells: XlsxCell[];
}

export interface XlsxSheet {
	name: string;
	/** Rows with at least one cell, in row order. */
	rows: XlsxRow[];
}

export interface XlsxWorkbook {
	sheets: XlsxSheet[];
}

const MAX_SHEETS = 50;
const MAX_ROW_NUMBER = 1_048_576;

// --- References ----------------------------------------------------------------------------------

/** 'A' is 1, 'Z' is 26, 'AA' is 27. Returns 0 for anything that is not a column name. */
export function columnNumber(name: string): number {
	if (!/^[A-Za-z]{1,3}$/.test(name)) return 0;
	let n = 0;
	for (const char of name.toUpperCase()) n = n * 26 + (char.charCodeAt(0) - 64);
	return n;
}

/** 1 is 'A', 27 is 'AA'. */
export function columnName(index: number): string {
	let n = index;
	let out = '';
	while (n > 0) {
		out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}

export function parseRef(ref: string): { col: number; row: number } | null {
	const match = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref.trim());
	if (!match) return null;
	const col = columnNumber(match[1]);
	const row = Number(match[2]);
	return col > 0 && row > 0 ? { col, row } : null;
}

// A cell reference inside formula text: not part of a longer word (LOG10( is a function, Sheet1!A1
// is a sheet name followed by a reference), optionally with $ anchors.
const REFERENCE = /(?<![A-Za-z0-9_.])(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(!])/g;

/**
 * The formula of a shared-formula dependent: the master's text with every relative reference moved
 * by the distance between the two cells. Text inside string literals is left alone. A reference
 * that would leave the sheet becomes #REF!, as it does in Excel.
 */
export function shiftFormula(text: string, rowDelta: number, colDelta: number): string {
	if (rowDelta === 0 && colDelta === 0) return text;
	return text
		.split(/("(?:[^"]|"")*")/)
		.map((part, index) =>
			index % 2 === 1
				? part
				: part.replace(
						REFERENCE,
						(_whole, colAnchor: string, letters: string, rowAnchor: string, digits: string) => {
							const col = colAnchor ? columnNumber(letters) : columnNumber(letters) + colDelta;
							const row = rowAnchor ? Number(digits) : Number(digits) + rowDelta;
							if (col < 1 || row < 1) return '#REF!';
							return `${colAnchor}${colAnchor ? letters : columnName(col)}${rowAnchor}${row}`;
						}
					)
		)
		.join('');
}

// --- XML -----------------------------------------------------------------------------------------

function localName(name: string): string {
	const colon = name.indexOf(':');
	return colon < 0 ? name : name.slice(colon + 1);
}

interface XmlHandlers {
	open?: (name: string, attributes: Record<string, string>) => void;
	text?: (text: string) => void;
	close?: (name: string) => void;
}

/** Streams one XML part through the handlers. Names are given without their namespace prefix. */
function walkXml(data: Buffer, handlers: XmlHandlers): void {
	const parser = new SaxesParser({ position: false });
	parser.on('doctype', () => {
		throw new ExcelUploadError('doctype');
	});
	parser.on('opentag', (tag) => {
		const attributes: Record<string, string> = {};
		for (const [key, value] of Object.entries(tag.attributes as Record<string, string>)) {
			attributes[localName(key)] = value;
		}
		handlers.open?.(localName(tag.name), attributes);
	});
	parser.on('text', (text) => handlers.text?.(text));
	parser.on('cdata', (text) => handlers.text?.(text));
	parser.on('closetag', (tag) => handlers.close?.(localName(tag.name)));
	try {
		parser.write(data.toString('utf8').replace(/^\uFEFF/, '')).close();
	} catch (error) {
		if (error instanceof ExcelUploadError) throw error;
		throw new ExcelUploadError('xml_invalid');
	}
}

function capped(text: string): string {
	return text.length > MAX_XLSX_CELL_CHARS ? text.slice(0, MAX_XLSX_CELL_CHARS) : text;
}

/**
 * `current` plus `text`, never longer than a cell may be. A hostile file with one huge formula or
 * string is cut while it is read, so it is not held whole in memory (a shared formula is shifted
 * once for every cell that uses it, so its length also bounds that work).
 */
function appended(current: string, text: string): string {
	return current.length >= MAX_XLSX_CELL_CHARS
		? current
		: current + text.slice(0, MAX_XLSX_CELL_CHARS - current.length);
}

// --- Parts ---------------------------------------------------------------------------------------

interface Relationship {
	id: string;
	type: string;
	target: string;
}

function readRelationships(zip: ZipArchive, path: string): Relationship[] {
	const data = zip.read(path);
	if (!data) return [];
	const found: Relationship[] = [];
	walkXml(data, {
		open: (name, attributes) => {
			if (name === 'Relationship' && attributes.Id && attributes.Target) {
				found.push({ id: attributes.Id, type: attributes.Type ?? '', target: attributes.Target });
			}
		}
	});
	return found;
}

/** The part a relationship points at, as a path inside the ZIP. */
function resolveTarget(basePath: string, target: string): string {
	if (target.startsWith('/')) return target.slice(1);
	const parts = basePath.split('/').slice(0, -1);
	for (const part of target.split('/')) {
		if (part === '..') parts.pop();
		else if (part !== '.' && part !== '') parts.push(part);
	}
	return parts.join('/');
}

function relsPathOf(part: string): string {
	const slash = part.lastIndexOf('/');
	return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
}

function readSharedStrings(zip: ZipArchive, path: string): string[] {
	const data = zip.read(path);
	if (!data) return [];
	const strings: string[] = [];
	let current = '';
	let inText = false;
	let phonetic = 0;
	walkXml(data, {
		open: (name) => {
			if (name === 'si') current = '';
			else if (name === 'rPh') phonetic += 1;
			else if (name === 't' && phonetic === 0) inText = true;
		},
		text: (text) => {
			if (inText) current = appended(current, text);
		},
		close: (name) => {
			if (name === 't') inText = false;
			else if (name === 'rPh') phonetic -= 1;
			else if (name === 'si') strings.push(capped(current));
		}
	});
	return strings;
}

interface SharedFormula {
	text: string;
	row: number;
	col: number;
}

function readSheet(data: Buffer, name: string, strings: string[]): XlsxSheet {
	const rows: XlsxRow[] = [];
	const masters = new Map<string, SharedFormula>();

	let rowNo = 0;
	let cells: XlsxCell[] = [];
	let col = 0;

	// State of the cell being read.
	let inCell = false;
	let cellType = '';
	let valueText = '';
	let inlineText = '';
	let formulaText = '';
	let formulaAttributes: Record<string, string> | null = null;
	let inFormula = false;
	let inValue = false;
	let inInline = false;
	let inInlineText = false;
	let phonetic = 0;

	const finishCell = () => {
		inCell = false;
		let formula: string | null = null;
		if (formulaAttributes) {
			if (formulaAttributes.t === 'shared' && formulaAttributes.si !== undefined) {
				if (formulaText.trim() !== '') {
					masters.set(formulaAttributes.si, { text: formulaText, row: rowNo, col });
					formula = formulaText;
				} else {
					const master = masters.get(formulaAttributes.si);
					formula = master ? shiftFormula(master.text, rowNo - master.row, col - master.col) : null;
				}
			} else if (formulaText.trim() !== '') {
				formula = formulaText;
			}
		}
		let value: CellValue = null;
		let error: string | null = null;
		switch (cellType) {
			case 's': {
				const index = Number(valueText);
				value = Number.isInteger(index) && index >= 0 ? (strings[index] ?? null) : null;
				break;
			}
			case 'str':
				value = capped(valueText);
				break;
			case 'inlineStr':
				value = capped(inlineText);
				break;
			case 'b':
				value = valueText.trim() === '1';
				break;
			case 'e':
				error = capped(valueText.trim());
				break;
			case 'd':
				value = capped(valueText.trim());
				break;
			default: {
				const text = valueText.trim();
				const number = text === '' ? Number.NaN : Number(text);
				value = Number.isFinite(number) ? number : null;
			}
		}
		if (value === null && formula === null && error === null) return;
		if (col > MAX_XLSX_COLUMNS) throw new ExcelUploadError('too_many_columns', name);
		cells.push({
			col,
			ref: `${columnName(col)}${rowNo}`,
			value,
			formula: formula === null ? null : `=${capped(formula)}`,
			error
		});
	};

	walkXml(data, {
		open: (tagName, attributes) => {
			switch (tagName) {
				case 'row': {
					const given = Number(attributes.r);
					rowNo = Number.isInteger(given) && given > 0 ? given : rowNo + 1;
					if (rowNo > MAX_ROW_NUMBER) throw new ExcelUploadError('xml_invalid');
					cells = [];
					col = 0;
					break;
				}
				case 'c': {
					const at = attributes.r ? parseRef(attributes.r) : null;
					col = at ? at.col : col + 1;
					inCell = true;
					cellType = attributes.t ?? 'n';
					valueText = '';
					inlineText = '';
					formulaText = '';
					formulaAttributes = null;
					break;
				}
				case 'f':
					if (inCell) {
						inFormula = true;
						formulaAttributes = attributes;
					}
					break;
				case 'v':
					if (inCell) inValue = true;
					break;
				case 'is':
					if (inCell) inInline = true;
					break;
				case 'rPh':
					phonetic += 1;
					break;
				case 't':
					if (inInline && phonetic === 0) inInlineText = true;
					break;
			}
		},
		text: (text) => {
			if (inFormula) formulaText = appended(formulaText, text);
			else if (inValue) valueText = appended(valueText, text);
			else if (inInlineText) inlineText = appended(inlineText, text);
		},
		close: (tagName) => {
			switch (tagName) {
				case 'f':
					inFormula = false;
					break;
				case 'v':
					inValue = false;
					break;
				case 't':
					inInlineText = false;
					break;
				case 'is':
					inInline = false;
					break;
				case 'rPh':
					phonetic -= 1;
					break;
				case 'c':
					finishCell();
					break;
				case 'row':
					if (cells.length > 0) {
						rows.push({ rowNo, cells });
						if (rows.length > MAX_XLSX_ROWS) throw new ExcelUploadError('too_many_rows', name);
					}
					cells = [];
					break;
			}
		}
	});
	rows.sort((a, b) => a.rowNo - b.rowNo);
	return { name, rows };
}

// --- Workbook ------------------------------------------------------------------------------------

const TYPE_END = {
	office: '/officeDocument',
	worksheet: '/worksheet',
	shared: '/sharedStrings'
} as const;

/**
 * Reads a workbook. Throws ExcelUploadError (a code, never the parser's text) for anything that is
 * not a plain, bounded .xlsx. Nothing is written anywhere.
 */
export function readWorkbook(bytes: Uint8Array): XlsxWorkbook {
	if (bytes.byteLength > MAX_XLSX_BYTES) throw new ExcelUploadError('too_large');
	if (
		bytes.byteLength < 4 ||
		bytes[0] !== 0x50 ||
		bytes[1] !== 0x4b ||
		bytes[2] !== 0x03 ||
		bytes[3] !== 0x04
	) {
		throw new ExcelUploadError('not_xlsx');
	}
	const zip = openZip(bytes);

	const types = zip.read('[Content_Types].xml');
	if (!types) throw new ExcelUploadError('not_a_workbook');
	if (/macroEnabled|vbaProject/i.test(types.toString('utf8'))) throw new ExcelUploadError('macros');

	const root = readRelationships(zip, '_rels/.rels').find((rel) =>
		rel.type.endsWith(TYPE_END.office)
	);
	const workbookPath = root ? resolveTarget('', root.target) : 'xl/workbook.xml';
	const workbookData = zip.read(workbookPath);
	if (!workbookData) throw new ExcelUploadError('not_a_workbook');

	const listed: Array<{ name: string; rid: string }> = [];
	walkXml(workbookData, {
		open: (tagName, attributes) => {
			if (tagName === 'sheet' && attributes.name && attributes.id) {
				listed.push({ name: attributes.name, rid: attributes.id });
			}
		}
	});
	if (listed.length === 0) throw new ExcelUploadError('not_a_workbook');
	if (listed.length > MAX_SHEETS) throw new ExcelUploadError('too_many_entries');

	const relationships = readRelationships(zip, relsPathOf(workbookPath));
	const sharedRel = relationships.find((rel) => rel.type.endsWith(TYPE_END.shared));
	const strings = sharedRel
		? readSharedStrings(zip, resolveTarget(workbookPath, sharedRel.target))
		: [];

	const sheets: XlsxSheet[] = [];
	for (const entry of listed) {
		const rel = relationships.find((candidate) => candidate.id === entry.rid);
		if (!rel || !rel.type.endsWith(TYPE_END.worksheet)) continue; // a chart sheet or the like
		const data = zip.read(resolveTarget(workbookPath, rel.target));
		if (!data) throw new ExcelUploadError('not_a_workbook');
		sheets.push(readSheet(data, entry.name, strings));
	}
	return { sheets };
}
