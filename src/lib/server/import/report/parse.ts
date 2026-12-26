// Reads a tournament performance report (the AltiusLive PDF of World Masters Hockey) from the text
// items of pdf/extract.ts: a label and value header, a "Notes" column next to the marks, and the
// "Match Assignments" table. Plain functions over TextItem[]; nothing of a report is logged.

import { extractTextItems, PdfReadError, type TextItem } from '../pdf/extract';
import type { Assignment, Report } from './types';

export class ReportUploadError extends Error {
	constructor(readonly code: 'no_file' | 'not_a_pdf' | 'too_large' | 'unreadable' | 'not_a_report') {
		super(code);
		this.name = 'ReportUploadError';
	}
}

/** Items this far apart vertically are one line. */
const SAME_LINE = 3;
/** A gap between two note lines larger than this many line heights starts a paragraph. */
const PARAGRAPH = 1.6;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
const FOOTER = /^(Powered by|Page \d+ of|Copyright)/;
const COLUMNS = ['Competition', 'Match', 'Date/Time', 'Result', 'Role'] as const;

/** Items grouped into lines, top to bottom, each line left to right. */
function linesOf(items: TextItem[]): TextItem[][] {
	const lines: TextItem[][] = [];
	for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
		const line = lines.at(-1);
		if (line && item.y - line[0].y <= SAME_LINE) line.push(item);
		else lines.push([item]);
	}
	return lines.map((line) => line.sort((a, b) => a.x - b.x));
}

const textOf = (items: TextItem[]): string =>
	items
		.map((item) => item.str)
		.join(' ')
		.replace(/\s+/g, ' ')
		.trim();

/** The value printed to the right of a label, on the same line. */
function valueOf(items: TextItem[], label: string): string | null {
	const found = items.find((item) => item.str.trim() === label);
	if (!found) return null;
	const right = items
		.filter((item) => Math.abs(item.y - found.y) <= SAME_LINE && item.x > found.x + found.width)
		.sort((a, b) => a.x - b.x);
	return textOf(right) || null;
}

/** The text of the notes column: wrapped lines joined, paragraphs kept. */
function notesOf(items: TextItem[], above: number): string {
	const header = items.find((item) => item.bold && item.str.trim() === 'Notes');
	if (!header) return '';
	const lines = linesOf(
		items.filter(
			(item) => item.x >= header.x - 2 && item.y > header.y + SAME_LINE && item.y < above - SAME_LINE
		)
	);
	const gaps = lines.slice(1).map((line, index) => line[0].y - lines[index][0].y);
	const usual = gaps.length > 0 ? Math.min(...gaps) : 0;
	let text = '';
	lines.forEach((line, index) => {
		const part = textOf(line);
		if (index === 0) text = part;
		else if (gaps[index - 1] > usual * PARAGRAPH) text += `\n\n${part}`;
		// A line that ends in a hyphen was broken at it ('warm-' 'up').
		else text += text.endsWith('-') ? part : ` ${part}`;
	});
	return text;
}

function realDate(value: RegExpExecArray): boolean {
	const [year, month, day, hour, minute] = value.slice(1).map(Number);
	const probe = new Date(Date.UTC(year, month - 1, day));
	return probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day && hour < 24 && minute < 60;
}

function assignmentOf(cells: string[]): Assignment | null {
	const [competition, matchText, when, printedResult, printedRole] = cells;
	// A long result can run into the role: '2 - 2 (3 - 1 SO)U1'.
	const joined = printedRole ? null : /^(.*?)\s*(U\d|RU)$/.exec(printedResult);
	const result = joined ? joined[1] : printedResult;
	const role = joined ? joined[2] : printedRole;
	const at = DATE_TIME.exec(when);
	// A row whose teams cannot be read is still listed: the owner can pick its match by hand.
	const teams = /^(.+?)\s+v\s+(.+?)(?:\s*\([^()]*\))?$/.exec(matchText);
	if (!at || !realDate(at)) return null;
	// 'CAN IMC' is Canada's side in the IMC grade: the grade is read from the whole text.
	const team = (name: string) => name.replace(/\s+IMC$/i, '').trim();
	return {
		competition,
		matchText,
		home: team(teams?.[1] ?? ''),
		away: team(teams?.[2] ?? ''),
		date: `${at[1]}-${at[2]}-${at[3]}`,
		time: `${at[4]}:${at[5]}`,
		result: result || null,
		role: role.toUpperCase()
	};
}

function assignmentsOf(items: TextItem[], below: number): Assignment[] {
	const lines = linesOf(items.filter((item) => item.y > below && !FOOTER.test(item.str)));
	const header = lines.find((line) => COLUMNS.every((name) => line.some((i) => i.str === name)));
	if (!header) return [];
	const starts = COLUMNS.map((name) => header.find((item) => item.str === name)!.x);
	const rows: string[][] = [];
	for (const line of lines) {
		if (line[0].y <= header[0].y || line.some((item) => item.str === 'Date/Time')) continue;
		const cells = starts.map((start, column) => {
			const end = starts[column + 1] ?? Number.POSITIVE_INFINITY;
			return textOf(line.filter((item) => item.x >= start - 3 && item.x < end - 3));
		});
		const previous = rows.at(-1);
		// A line without a date continues a cell that was wrapped.
		if (!DATE_TIME.test(cells[2]) && previous) {
			cells.forEach((cell, column) => {
				if (cell) previous[column] = `${previous[column]} ${cell}`;
			});
		} else rows.push(cells);
	}
	return rows.flatMap((cells) => assignmentOf(cells) ?? []);
}

/** The report in the text items, or null when this is not one. */
export function readReport(items: TextItem[]): Report | null {
	const trimmed = items.filter((item) => item.str.trim() !== '');
	const title = trimmed.find((item) => item.str.trim() === 'Performance Report');
	const table = trimmed.find((item) => item.str.trim() === 'Match Assignments');
	const event = valueOf(trimmed, 'Event');
	if (!title || !table || !event) return null;
	const assignments = assignmentsOf(trimmed, table.y);
	if (assignments.length === 0) return null;
	return {
		event,
		location: valueOf(trimmed, 'Location'),
		dates: valueOf(trimmed, 'Dates'),
		enteredBy: valueOf(trimmed, 'Entered By'),
		mark: valueOf(trimmed, 'Performance Outcome'),
		notes: notesOf(trimmed, table.y),
		assignments
	};
}

export async function parseReport(bytes: Uint8Array): Promise<Report> {
	let items: TextItem[];
	try {
		items = (await extractTextItems(bytes)).items;
	} catch (cause) {
		if (!(cause instanceof PdfReadError)) throw cause;
		throw new ReportUploadError(cause.code === 'not_a_pdf' ? 'not_a_pdf' : 'unreadable');
	}
	const report = readReport(items);
	if (!report) throw new ReportUploadError('not_a_report');
	return report;
}
