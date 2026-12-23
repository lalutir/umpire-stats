// Builds .xlsx workbooks in code for the Excel importer tests, so no real spreadsheet is ever
// committed. A workbook is a ZIP container of XML parts; the writer here covers what the reader has
// to cope with (shared and inline strings, rich text, formulas with cached values, shared formulas,
// string and error results, prefixed element names) and the hostile variants the limits guard
// against (a macro part, a DOCTYPE, lying sizes and checksums, ZIP64 and encryption markers,
// padding entries).

import { crc32, deflateRawSync } from 'node:zlib';

// --- ZIP -----------------------------------------------------------------------------------------

export interface ZipEntryInput {
	name: string;
	data: Uint8Array | string;
	/** 0 stored, 8 deflate (default). Anything else is written as given (an unsupported method). */
	method?: number;
	/** What the headers claim as the uncompressed size, when it is not the real one. */
	declaredSize?: number;
	/** What the headers claim as the CRC-32, when it is not the real one. */
	declaredCrc?: number;
	/** General purpose flags (bit 0 marks an encrypted entry). */
	flags?: number;
	/** Write 0xFFFFFFFF sizes, the ZIP64 marker. */
	zip64Sizes?: boolean;
}

export interface ZipOptions {
	/** Write the ZIP64 marker into the end of central directory record. */
	zip64?: boolean;
	/** Claim another number of entries in the end of central directory record. */
	claimedEntries?: number;
	/** Bytes written in front of the archive (a ZIP does not have to start at offset 0). */
	prefix?: Uint8Array;
}

function bytesOf(data: Uint8Array | string): Uint8Array {
	return typeof data === 'string' ? new TextEncoder().encode(data) : data;
}

export function buildZip(entries: ZipEntryInput[], options: ZipOptions = {}): Uint8Array {
	const chunks: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	const push = (buffer: Buffer) => {
		chunks.push(buffer);
		offset += buffer.length;
	};

	for (const entry of entries) {
		const raw = Buffer.from(bytesOf(entry.data));
		const method = entry.method ?? 8;
		const body = method === 8 ? deflateRawSync(raw) : raw;
		const name = Buffer.from(entry.name, 'utf8');
		const crc = entry.declaredCrc ?? crc32(raw);
		const size = entry.declaredSize ?? raw.length;
		const flags = entry.flags ?? 0;
		const compressedField = entry.zip64Sizes ? 0xffffffff : body.length;
		const sizeField = entry.zip64Sizes ? 0xffffffff : size;

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(flags, 6);
		local.writeUInt16LE(method, 8);
		local.writeUInt32LE(crc >>> 0, 14);
		local.writeUInt32LE(compressedField, 18);
		local.writeUInt32LE(sizeField, 22);
		local.writeUInt16LE(name.length, 26);
		const localOffset = offset;
		push(local);
		push(name);
		push(body);

		const header = Buffer.alloc(46);
		header.writeUInt32LE(0x02014b50, 0);
		header.writeUInt16LE(20, 4);
		header.writeUInt16LE(20, 6);
		header.writeUInt16LE(flags, 8);
		header.writeUInt16LE(method, 10);
		header.writeUInt32LE(crc >>> 0, 16);
		header.writeUInt32LE(compressedField, 20);
		header.writeUInt32LE(sizeField, 24);
		header.writeUInt16LE(name.length, 28);
		header.writeUInt32LE(localOffset, 42);
		central.push(header, name);
	}

	const centralOffset = offset;
	let centralSize = 0;
	for (const buffer of central) {
		push(buffer);
		centralSize += buffer.length;
	}

	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	const count = options.claimedEntries ?? entries.length;
	end.writeUInt16LE(options.zip64 ? 0xffff : count, 8);
	end.writeUInt16LE(options.zip64 ? 0xffff : count, 10);
	end.writeUInt32LE(centralSize, 12);
	end.writeUInt32LE(options.zip64 ? 0xffffffff : centralOffset, 16);
	push(end);

	const all = Buffer.concat(chunks);
	return options.prefix ? Buffer.concat([Buffer.from(options.prefix), all]) : all;
}

// --- Workbook ------------------------------------------------------------------------------------

export interface CellSpec {
	/** The cached value: a number, text (formula text result when `f` is set), or a boolean. */
	v?: string | number | boolean | null;
	/** Formula text without the leading '='. */
	f?: string;
	/** Part of a shared formula: the master gives `ref`, the others only the `si`. */
	shared?: { si: number; ref?: string };
	/** An error value such as '#DIV/0!'. */
	error?: string;
	/** Write this text as an inline string whatever the workbook option says. */
	inline?: boolean;
}
export type CellInput = null | undefined | string | number | boolean | CellSpec;

export interface SheetInput {
	name: string;
	/** rows[0] is row 1, cells[0] is column A. A null row or cell is left out of the file. */
	rows: Array<CellInput[] | null>;
}

export interface WorkbookOptions {
	/** Write every text as an inline string instead of a shared string. */
	inlineStrings?: boolean;
	/** Write shared strings as rich text runs, with a phonetic run that must be ignored. */
	richText?: boolean;
	/** Use a prefix on every element ('x:worksheet') instead of the default namespace. */
	prefix?: string;
	/** Add an xl/vbaProject.bin part and the macro content type. */
	macro?: boolean;
	/** Put a DOCTYPE in the workbook part. */
	docType?: boolean;
	/** Entries added after the workbook parts. */
	extraEntries?: ZipEntryInput[];
	/** Worksheet part paths as absolute ('/xl/worksheets/..') instead of relative targets. */
	absoluteTargets?: boolean;
	zip?: ZipOptions;
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

export function xmlEscape(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

export function columnLetter(index: number): string {
	let n = index + 1;
	let out = '';
	while (n > 0) {
		const rest = (n - 1) % 26;
		out = String.fromCharCode(65 + rest) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}

function textElement(tag: string, text: string): string {
	const space = text !== text.trim() || /\s{2,}/.test(text) ? ' xml:space="preserve"' : '';
	return `<${tag}${space}>${xmlEscape(text)}</${tag}>`;
}

/** Evaluates plain arithmetic such as 9/1.2 or (3+4+4+3)/2 for the cached value of a formula. */
export function calc(expression: string): number {
	if (!/^[0-9+\-*/(). ]+$/.test(expression)) throw new Error(`Not plain arithmetic: ${expression}`);
	// The expression is validated above: digits, operators, brackets, dots and spaces only.
	return new Function(`return (${expression});`)() as number;
}

/** A cell with a formula and its cached value, e.g. formula('=9/1.2') (value 7.5). */
export function formula(text: string, cached?: number | string | null): CellSpec {
	const body = text.replace(/^=/, '');
	return { f: body, v: cached === undefined ? calc(body) : cached };
}

export function buildXlsx(sheets: SheetInput[], options: WorkbookOptions = {}): Uint8Array {
	const prefix = options.prefix ? `${options.prefix}:` : '';
	const nsAttribute = options.prefix ? `xmlns:${options.prefix}="${MAIN}"` : `xmlns="${MAIN}"`;
	const tag = (name: string) => `${prefix}${name}`;

	const shared: string[] = [];
	const sharedIndex = new Map<string, number>();
	const sharedOf = (text: string): number => {
		const known = sharedIndex.get(text);
		if (known !== undefined) return known;
		shared.push(text);
		sharedIndex.set(text, shared.length - 1);
		return shared.length - 1;
	};

	const sheetXml = sheets.map((sheet) => {
		const rows: string[] = [];
		sheet.rows.forEach((cells, rowIndex) => {
			if (!cells) return;
			const rowNo = rowIndex + 1;
			const out: string[] = [];
			cells.forEach((input, colIndex) => {
				if (input === null || input === undefined) return;
				const ref = `${columnLetter(colIndex)}${rowNo}`;
				out.push(cellXml(ref, input, options, sharedOf, tag));
			});
			if (out.length > 0) rows.push(`<${tag('row')} r="${rowNo}">${out.join('')}</${tag('row')}>`);
		});
		return (
			`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
			`<${tag('worksheet')} ${nsAttribute}><${tag('sheetData')}>${rows.join('')}</${tag('sheetData')}></${tag('worksheet')}>`
		);
	});

	const sharedXml =
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<${tag('sst')} ${nsAttribute} count="${shared.length}" uniqueCount="${shared.length}">` +
		shared
			.map((text) =>
				options.richText
					? `<${tag('si')}><${tag('r')}>${textElement(tag('t'), text.slice(0, 1))}</${tag('r')}>` +
						`<${tag('r')}>${textElement(tag('t'), text.slice(1))}</${tag('r')}>` +
						`<${tag('rPh')}>${textElement(tag('t'), 'ignored phonetic text')}</${tag('rPh')}></${tag('si')}>`
					: `<${tag('si')}>${textElement(tag('t'), text)}</${tag('si')}>`
			)
			.join('') +
		`</${tag('sst')}>`;

	const doctype = options.docType ? `<!DOCTYPE workbook [<!ENTITY a "aaaa">]>` : '';
	const workbookXml =
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${doctype}` +
		`<${tag('workbook')} ${nsAttribute} xmlns:r="${REL}"><${tag('sheets')}>` +
		sheets
			.map(
				(sheet, index) =>
					`<${tag('sheet')} name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
			)
			.join('') +
		`</${tag('sheets')}></${tag('workbook')}>`;

	const target = (index: number) =>
		options.absoluteTargets
			? `/xl/worksheets/sheet${index + 1}.xml`
			: `worksheets/sheet${index + 1}.xml`;
	const workbookRels =
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">` +
		sheets
			.map(
				(_, index) =>
					`<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="${target(index)}"/>`
			)
			.join('') +
		`<Relationship Id="rId${sheets.length + 1}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>` +
		`</Relationships>`;

	const contentTypes =
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
		`<Default Extension="xml" ContentType="application/xml"/>` +
		`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
		`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
		sheets
			.map(
				(_, index) =>
					`<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
			)
			.join('') +
		(options.macro
			? `<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>`
			: '') +
		`</Types>`;

	const rootRels =
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">` +
		`<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

	const entries: ZipEntryInput[] = [
		{ name: '[Content_Types].xml', data: contentTypes },
		{ name: '_rels/.rels', data: rootRels },
		{ name: 'xl/workbook.xml', data: workbookXml },
		{ name: 'xl/_rels/workbook.xml.rels', data: workbookRels }
	];
	sheetXml.forEach((xml, index) => {
		entries.push({ name: `xl/worksheets/sheet${index + 1}.xml`, data: xml });
	});
	if (!options.inlineStrings || shared.length > 0) {
		entries.push({ name: 'xl/sharedStrings.xml', data: sharedXml });
	}
	if (options.macro) entries.push({ name: 'xl/vbaProject.bin', data: 'not really a macro' });
	entries.push(...(options.extraEntries ?? []));
	return buildZip(entries, options.zip);
}

function cellXml(
	ref: string,
	input: Exclude<CellInput, null | undefined>,
	options: WorkbookOptions,
	sharedOf: (text: string) => number,
	tag: (name: string) => string
): string {
	const c = tag('c');
	const f = tag('f');
	const v = tag('v');
	const spec: CellSpec =
		typeof input === 'object' ? input : typeof input === 'string' ? { v: input } : { v: input };

	const formulaXml = (): string => {
		if (spec.shared) {
			const attributes = `t="shared" si="${spec.shared.si}"${spec.shared.ref ? ` ref="${spec.shared.ref}"` : ''}`;
			return spec.f !== undefined
				? `<${f} ${attributes}>${xmlEscape(spec.f)}</${f}>`
				: `<${f} ${attributes}/>`;
		}
		return spec.f !== undefined ? `<${f}>${xmlEscape(spec.f)}</${f}>` : '';
	};

	if (spec.error !== undefined) {
		return `<${c} r="${ref}" t="e">${formulaXml()}<${v}>${xmlEscape(spec.error)}</${v}></${c}>`;
	}
	const value = spec.v;
	if (typeof value === 'string') {
		if (spec.f !== undefined || spec.shared) {
			return `<${c} r="${ref}" t="str">${formulaXml()}<${v}>${xmlEscape(value)}</${v}></${c}>`;
		}
		if (spec.inline || options.inlineStrings) {
			return `<${c} r="${ref}" t="inlineStr"><${tag('is')}>${textElement(tag('t'), value)}</${tag('is')}></${c}>`;
		}
		return `<${c} r="${ref}" t="s"><${v}>${sharedOf(value)}</${v}></${c}>`;
	}
	if (typeof value === 'boolean') {
		return `<${c} r="${ref}" t="b">${formulaXml()}<${v}>${value ? 1 : 0}</${v}></${c}>`;
	}
	if (typeof value === 'number') {
		return `<${c} r="${ref}">${formulaXml()}<${v}>${String(value)}</${v}></${c}>`;
	}
	// Formula without a cached value.
	return `<${c} r="${ref}">${formulaXml()}</${c}>`;
}

/** Text of an entry of a ZIP built by buildZip (for tests that pick a workbook apart). */
export function entryNames(zip: Uint8Array): string[] {
	const buffer = Buffer.from(zip);
	const names: string[] = [];
	let at = buffer.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
	while (at >= 0 && at + 46 <= buffer.length) {
		const nameLength = buffer.readUInt16LE(at + 28);
		const extraLength = buffer.readUInt16LE(at + 30);
		const commentLength = buffer.readUInt16LE(at + 32);
		names.push(buffer.toString('utf8', at + 46, at + 46 + nameLength));
		at += 46 + nameLength + extraLength + commentLength;
		if (buffer.readUInt32LE(at) !== 0x02014b50) break;
	}
	return names;
}
