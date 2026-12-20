// Layout of a page from its text items: runs (a stretch of text on one line in one font) and lines
// (all runs at one height). Pure functions over TextItem[], so they work the same whether the PDF
// writer put a whole line, a word or a single glyph into one item.

import type { TextItem } from './extract';

/** A stretch of text on one line, in one font. */
export interface Run {
	text: string;
	x0: number;
	x1: number;
	y: number;
	size: number;
	bold: boolean;
}

/** Every run at one height, left to right. */
export interface Line {
	y: number;
	runs: Run[];
	text: string;
	/** The bold runs only, joined with spaces. */
	boldText: string;
	hasBold: boolean;
	x0: number;
}

/** Items whose baselines differ by at most this many points are on the same line. */
export const SAME_LINE = 2;
/** A gap wider than this many font sizes between two items starts a new run (a new cell). */
const RUN_GAP = 0.9;
/** A gap wider than this many font sizes, inside a run, is written as a space. */
const SPACE_GAP = 0.12;

/**
 * The key two texts are compared by: lower case letters and digits only. It ignores spacing,
 * punctuation, accents (NFD), line breaks and case, so a wrapped or word-split text matches.
 */
export function compact(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '');
}

function groupByLine<T extends { y: number }>(entries: T[]): T[][] {
	const sorted = [...entries].sort((a, b) => a.y - b.y);
	const groups: T[][] = [];
	let reference = Number.NaN;
	for (const entry of sorted) {
		const current = groups[groups.length - 1];
		if (current && Math.abs(entry.y - reference) <= SAME_LINE) {
			current.push(entry);
		} else {
			groups.push([entry]);
			reference = entry.y;
		}
	}
	return groups;
}

/** Joins the items of a PDF into runs. */
export function toRuns(items: TextItem[]): Run[] {
	const runs: Run[] = [];
	for (const group of groupByLine(items)) {
		group.sort((a, b) => a.x - b.x);
		let run: Run | null = null;
		let spaceBefore = false;
		for (const item of group) {
			if (item.str.trim() === '') {
				// pdfjs writes a gap between two words as an item of its own. Its width can span a
				// whole column gap, so it only says "a space here", never how far the text went.
				spaceBefore = true;
				continue;
			}
			const size: number = item.height > 0 ? item.height : ((run as Run | null)?.size ?? 10);
			const gap: number = run ? item.x - run.x1 : Number.POSITIVE_INFINITY;
			if (run && item.bold === run.bold && gap <= RUN_GAP * size && gap >= -size) {
				const startsSpaced = /^\s/.test(item.str);
				if ((spaceBefore || gap > SPACE_GAP * size) && !startsSpaced && !run.text.endsWith(' ')) {
					run.text += ' ';
				}
				run.text += item.str;
				run.x1 = item.x + item.width;
			} else {
				if (run) runs.push(run);
				run = {
					text: item.str,
					x0: item.x,
					x1: item.x + item.width,
					y: item.y,
					size,
					bold: item.bold
				};
			}
			spaceBefore = /\s$/.test(item.str);
		}
		if (run) runs.push(run);
	}
	for (const run of runs) run.text = run.text.replace(/\s+/g, ' ').trim();
	return runs.filter((run) => run.text !== '');
}

/** Groups runs into lines, top to bottom (pages in order), runs left to right. */
export function toLines(runs: Run[]): Line[] {
	return groupByLine(runs).map((group) => {
		const sorted = [...group].sort((a, b) => a.x0 - b.x0);
		const bold = sorted.filter((run) => run.bold);
		return {
			y: sorted[0].y,
			runs: sorted,
			text: sorted.map((run) => run.text).join(' '),
			boldText: bold.map((run) => run.text).join(' '),
			hasBold: bold.length > 0,
			x0: sorted[0].x0
		};
	});
}
