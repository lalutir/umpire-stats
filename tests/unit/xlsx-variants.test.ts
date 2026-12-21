import { describe, expect, it } from 'vitest';
import { ExcelUploadError, type UploadErrorCode } from '../../src/lib/server/import/xlsx/errors';
import { readWorkbook, type XlsxSheet } from '../../src/lib/server/import/xlsx/read';
import { buildZip, type ZipEntryInput } from '../helpers/xlsx';

// The workbooks Excel and other tools write are not all shaped like the ones tests/helpers/xlsx.ts
// writes. These parts are written by hand: cells and rows without references, rows out of order,
// shared strings that are missing or out of range, dates and booleans, a chart sheet, a missing
// part. Nothing here is a real workbook: every value is made up.

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';

function codeOf(fn: () => unknown): UploadErrorCode | 'no error' {
	try {
		fn();
		return 'no error';
	} catch (error) {
		if (error instanceof ExcelUploadError) return error.code;
		throw error;
	}
}

interface Parts {
	/** The body of <sheetData>, or the whole worksheet part when it starts with '<worksheet'. */
	rows?: string;
	sharedStrings?: string | null;
	/** The <sheets> element of the workbook, when it is not the one sheet `S`. */
	sheets?: string;
	/** The <Relationship> elements of the workbook, when they are not the one worksheet. */
	relationships?: string;
	/** Leave out _rels/.rels, as some writers do. */
	noRootRels?: boolean;
	/** Parts replaced or added. */
	entries?: ZipEntryInput[];
	/** Bytes put in front of the worksheet XML (a byte order mark). */
	sheetPrefix?: string;
}

function workbook(parts: Parts = {}): Uint8Array {
	const sheets = parts.sheets ?? `<sheet name="S" sheetId="1" r:id="rId1"/>`;
	const relationships =
		parts.relationships ??
		`<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
			(parts.sharedStrings === null || parts.sharedStrings === undefined
				? ''
				: `<Relationship Id="rId9" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>`);
	const entries: ZipEntryInput[] = [
		{
			name: '[Content_Types].xml',
			data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
		},
		...(parts.noRootRels
			? []
			: [
					{
						name: '_rels/.rels',
						data: `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
					}
				]),
		{
			name: 'xl/workbook.xml',
			data: `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets}</sheets></workbook>`
		},
		{
			name: 'xl/_rels/workbook.xml.rels',
			data: `<Relationships xmlns="${PKG}">${relationships}</Relationships>`
		},
		{
			name: 'xl/worksheets/sheet1.xml',
			data:
				(parts.sheetPrefix ?? '') +
				(parts.rows?.startsWith('<worksheet')
					? parts.rows
					: `<worksheet xmlns="${MAIN}"><sheetData>${parts.rows ?? ''}</sheetData></worksheet>`)
		}
	];
	if (parts.sharedStrings !== null && parts.sharedStrings !== undefined) {
		entries.push({
			name: 'xl/sharedStrings.xml',
			data: `<sst xmlns="${MAIN}">${parts.sharedStrings}</sst>`
		});
	}
	for (const extra of parts.entries ?? []) {
		const at = entries.findIndex((entry) => entry.name === extra.name);
		if (at >= 0) entries[at] = extra;
		else entries.push(extra);
	}
	return buildZip(entries);
}

const sheetOf = (parts: Parts): XlsxSheet => readWorkbook(workbook(parts)).sheets[0];
const cellOf = (sheet: XlsxSheet, ref: string) =>
	sheet.rows.flatMap((row) => row.cells).find((cell) => cell.ref === ref);

describe('cells and rows as other writers write them', () => {
	it('places a row or a cell without a reference after the one before it', () => {
		const sheet = sheetOf({
			rows: `<row><c t="inlineStr"><is><t>a</t></is></c><c t="inlineStr"><is><t>b</t></is></c></row>
				<row r="5"><c><v>1</v></c><c r="D5"><v>2</v></c><c><v>3</v></c></row>
				<row><c><v>9</v></c></row>`
		});
		expect(sheet.rows.map((row) => row.rowNo)).toEqual([1, 5, 6]);
		expect(sheet.rows[0].cells.map((cell) => [cell.ref, cell.value])).toEqual([
			['A1', 'a'],
			['B1', 'b']
		]);
		// Without a reference a cell follows its neighbour; with one it goes where it says.
		expect(sheet.rows[1].cells.map((cell) => [cell.ref, cell.value])).toEqual([
			['A5', 1],
			['D5', 2],
			['E5', 3]
		]);
		expect(cellOf(sheet, 'A6')?.value).toBe(9);
	});

	it('returns rows in row order whatever order the file has them in', () => {
		const sheet = sheetOf({
			rows: `<row r="7"><c r="A7"><v>7</v></c></row><row r="2"><c r="A2"><v>2</v></c></row>
				<row r="4"><c r="A4"><v>4</v></c></row>`
		});
		expect(sheet.rows.map((row) => row.rowNo)).toEqual([2, 4, 7]);
	});

	it('keeps a boolean false, a date text and an error, and drops an empty or unreadable cell', () => {
		const sheet = sheetOf({
			rows: `<row r="1">
				<c r="A1" t="b"><v>0</v></c>
				<c r="B1" t="b"><v>1</v></c>
				<c r="C1" t="d"><v> 2025-03-09T00:00:00 </v></c>
				<c r="D1" t="e"><v>#N/A</v></c>
				<c r="E1"><v>not a number</v></c>
				<c r="F1"><v></v></c>
				<c r="G1" s="3"/>
				<c r="H1"><v>1E-3</v></c>
				<c r="I1"><v>Infinity</v></c>
			</row>`
		});
		expect(sheet.rows[0].cells.map((cell) => [cell.ref, cell.value, cell.error])).toEqual([
			['A1', false, null],
			['B1', true, null],
			['C1', '2025-03-09T00:00:00', null],
			['D1', null, '#N/A'],
			['H1', 0.001, null]
		]);
	});

	it('reads a date typed into a cell as its serial number', () => {
		const sheet = sheetOf({ rows: '<row r="1"><c r="A1" s="14"><v>45725</v></c></row>' });
		expect(cellOf(sheet, 'A1')?.value).toBe(45725);
	});

	it('gives a shared string that does not exist no value, rather than a wrong one', () => {
		const sheet = sheetOf({
			sharedStrings: '<si><t>only</t></si>',
			rows: `<row r="1">
				<c r="A1" t="s"><v>0</v></c>
				<c r="B1" t="s"><v>7</v></c>
				<c r="C1" t="s"><v>-1</v></c>
				<c r="D1" t="s"><v>1.5</v></c>
				<c r="E1" t="s"><v>x</v></c>
			</row>`
		});
		expect(sheet.rows[0].cells.map((cell) => [cell.ref, cell.value])).toEqual([['A1', 'only']]);
	});

	it('reads a workbook that has no shared strings part', () => {
		const sheet = sheetOf({
			sharedStrings: null,
			rows: '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>5</v></c></row>'
		});
		expect(sheet.rows[0].cells.map((cell) => [cell.ref, cell.value])).toEqual([['B1', 5]]);
	});

	it('joins the runs of a rich text string and the text of a formula result of any length', () => {
		const sheet = sheetOf({
			sharedStrings:
				'<si><r><t>Ann</t></r><r><rPr><b/></rPr><t xml:space="preserve">a </t></r><r><t>Test</t></r><rPh sb="0" eb="1"><t>ignored</t></rPh></si>',
			rows: `<row r="1"><c r="A1" t="s"><v>0</v></c>
				<c r="B1" t="str"><f>"x"&amp;"y"</f><v>xy</v></c></row>`
		});
		expect(cellOf(sheet, 'A1')?.value).toBe('Anna Test');
		expect(cellOf(sheet, 'B1')).toMatchObject({ value: 'xy', formula: '="x"&"y"' });
	});

	it('leaves a shared formula without its master with no formula and keeps the value', () => {
		const sheet = sheetOf({
			rows: '<row r="3"><c r="D3"><f t="shared" si="4"/><v>8.5</v></c></row>'
		});
		expect(cellOf(sheet, 'D3')).toMatchObject({ value: 8.5, formula: null });
	});

	it('tolerates a byte order mark in front of the worksheet', () => {
		const sheet = sheetOf({
			sheetPrefix: '\uFEFF',
			rows: '<row r="1"><c r="A1"><v>3</v></c></row>'
		});
		expect(cellOf(sheet, 'A1')?.value).toBe(3);
	});

	it('finds the workbook without a root relationships part', () => {
		const sheet = sheetOf({ noRootRels: true, rows: '<row r="1"><c r="A1"><v>3</v></c></row>' });
		expect(cellOf(sheet, 'A1')?.value).toBe(3);
	});
});

describe('workbooks that are shaped differently', () => {
	const row = '<row r="1"><c r="A1"><v>1</v></c></row>';

	it('skips a sheet that is not a worksheet (a chart sheet) and keeps the order of the rest', () => {
		const book = readWorkbook(
			workbook({
				rows: row,
				sheets:
					'<sheet name="Grafiek" sheetId="2" r:id="rId2"/><sheet name="S" sheetId="1" r:id="rId1"/><sheet name="Weg" sheetId="3" r:id="rId8"/>',
				relationships: `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>
					<Relationship Id="rId2" Type="${REL}/chartsheet" Target="chartsheets/sheet1.xml"/>`
			})
		);
		// The chart sheet and the sheet without a relationship are left out, not an error.
		expect(book.sheets.map((sheet) => sheet.name)).toEqual(['S']);
	});

	it('refuses a workbook whose worksheet part is missing', () => {
		expect(
			codeOf(() =>
				readWorkbook(
					workbook({
						rows: row,
						relationships: `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/gone.xml"/>`
					})
				)
			)
		).toBe('not_a_workbook');
	});

	it('refuses a workbook that lists no sheets, and one that lists too many', () => {
		expect(codeOf(() => readWorkbook(workbook({ rows: row, sheets: '' })))).toBe('not_a_workbook');
		const many = Array.from(
			{ length: 51 },
			(_, index) => `<sheet name="S${index}" sheetId="${index + 1}" r:id="rId1"/>`
		).join('');
		expect(codeOf(() => readWorkbook(workbook({ rows: row, sheets: many })))).toBe(
			'too_many_entries'
		);
	});

	it('refuses a workbook without its content types part or workbook part', () => {
		const bytes = workbook({ rows: row });
		expect(codeOf(() => readWorkbook(bytes))).toBe('no error');
		const noTypes = buildZip([
			{ name: 'xl/workbook.xml', data: '<workbook/>' },
			{ name: 'xl/worksheets/sheet1.xml', data: '<worksheet/>' }
		]);
		expect(codeOf(() => readWorkbook(noTypes))).toBe('not_a_workbook');
		const noWorkbook = buildZip([
			{ name: '[Content_Types].xml', data: '<Types/>' },
			{ name: 'xl/worksheets/sheet1.xml', data: '<worksheet/>' }
		]);
		expect(codeOf(() => readWorkbook(noWorkbook))).toBe('not_a_workbook');
	});

	it('refuses a row number beyond the last row of a sheet', () => {
		expect(
			codeOf(() =>
				readWorkbook(workbook({ rows: '<row r="1048577"><c r="A1"><v>1</v></c></row>' }))
			)
		).toBe('xml_invalid');
		expect(
			codeOf(() =>
				readWorkbook(workbook({ rows: '<row r="1048576"><c r="A1"><v>1</v></c></row>' }))
			)
		).toBe('no error');
	});

	it('refuses worksheet XML that is cut off, with a code and not the parser text', () => {
		const bytes = workbook({ rows: '<worksheet><sheetData><row r="1"><c r="A1"><v>1' });
		expect(codeOf(() => readWorkbook(bytes))).toBe('xml_invalid');
		let message = '';
		try {
			readWorkbook(bytes);
		} catch (error) {
			message = (error as Error).message;
		}
		expect(message).toBe('xml_invalid');
	});

	it('refuses a shared strings part with a DOCTYPE, not only the workbook part', () => {
		const bytes = workbook({
			rows: row,
			sharedStrings: '<si><t>x</t></si>',
			entries: [
				{
					name: 'xl/sharedStrings.xml',
					data: `<!DOCTYPE sst [<!ENTITY e "boom">]><sst xmlns="${MAIN}"><si><t>&e;</t></si></sst>`
				}
			]
		});
		expect(codeOf(() => readWorkbook(bytes))).toBe('doctype');
	});

	it('does not expand an entity that is not declared and does not read an external one', () => {
		const bytes = workbook({
			rows: `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&xxe;</t></is></c></row></sheetData></worksheet>`
		});
		expect(codeOf(() => readWorkbook(bytes))).toBe('xml_invalid');
	});
});
