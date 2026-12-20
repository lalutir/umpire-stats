// Dry check of the PDF reader on a batch of files, for `npm run pdf:check`: parses and normalises
// each file and summarises what it found, without touching a database. The table has no names of
// people or teams unless asked for, so it can be pasted into an issue.

import { normaliseForm } from './normalise';
import { parsePdf } from './parse';

export interface CheckedFile {
	file: string;
	ok: boolean;
	code: string | null;
	kind: string | null;
	template: string | null;
	scores: number[];
	score10: number | null;
	source: string | null;
	discipline: string | null;
	date: string | null;
	season: string | null;
	matchKey: string | null;
	warnings: string[];
	/** Only with includeNames. */
	home?: string;
	away?: string;
}

export async function checkPdf(
	file: string,
	bytes: Uint8Array,
	includeNames = false
): Promise<CheckedFile> {
	const parsed = await parsePdf(bytes);
	if (!parsed.ok) {
		return {
			file,
			ok: false,
			code: parsed.error.code,
			kind: null,
			template: null,
			scores: [],
			score10: null,
			source: null,
			discipline: null,
			date: null,
			season: null,
			matchKey: null,
			warnings: []
		};
	}
	try {
		const n = normaliseForm(parsed.form);
		return {
			file,
			ok: true,
			code: null,
			kind: parsed.form.kind,
			template: parsed.form.template,
			scores: parsed.form.items.map((item) => item.score),
			score10: parsed.form.score10,
			source: n.grade.source,
			discipline: n.match.discipline,
			date: n.match.matchDate,
			season: n.match.seasonLabel,
			matchKey: n.match.externalId,
			warnings: n.warnings,
			...(includeNames ? { home: n.match.home, away: n.match.away } : {})
		};
	} catch {
		return {
			file,
			ok: false,
			code: 'invalid_date',
			kind: parsed.form.kind,
			template: parsed.form.template,
			scores: [],
			score10: null,
			source: null,
			discipline: null,
			date: null,
			season: null,
			matchKey: null,
			warnings: []
		};
	}
}

function tally(values: Array<string | null>): Record<string, number> {
	const result: Record<string, number> = {};
	for (const value of values) result[value ?? 'none'] = (result[value ?? 'none'] ?? 0) + 1;
	return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

export interface CheckSummary {
	files: number;
	read: number;
	failed: Record<string, number>;
	kinds: Record<string, number>;
	templates: Record<string, number>;
	matches: number;
	matchesPerSeason: Record<string, number>;
	discipline: Record<string, number>;
	warnings: Record<string, number>;
}

export function summarise(results: CheckedFile[]): CheckSummary {
	const read = results.filter((result) => result.ok);
	const keys = new Map<string, string>();
	for (const result of read) if (result.matchKey) keys.set(result.matchKey, result.season ?? 'none');
	const perMatchDiscipline = new Map<string, string | null>();
	for (const result of read) if (result.matchKey) perMatchDiscipline.set(result.matchKey, result.discipline);
	return {
		files: results.length,
		read: read.length,
		failed: tally(results.filter((result) => !result.ok).map((result) => result.code)),
		kinds: tally(read.map((result) => result.source)),
		templates: tally(read.map((result) => result.template)),
		matches: keys.size,
		matchesPerSeason: tally([...keys.values()]),
		discipline: tally([...perMatchDiscipline.values()]),
		warnings: tally(read.flatMap((result) => result.warnings))
	};
}

export function formatTable(results: CheckedFile[]): string {
	const header = ['#', 'source', 'tpl', 'items', 'grade', 'date', 'discipline', 'status'];
	const rows = results.map((result, index) => [
		String(index + 1),
		result.source ?? '-',
		result.template ?? '-',
		result.scores.join(',') || '-',
		result.score10 === null ? '-' : result.score10.toFixed(2),
		result.date ?? '-',
		result.discipline ?? '-',
		result.ok ? (result.warnings.length ? `ok (${result.warnings.join(' ')})` : 'ok') : `FAILED ${result.code}`
	]);
	const widths = header.map((title, column) =>
		Math.max(title.length, ...rows.map((row) => row[column].length))
	);
	const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd();
	return [line(header), line(widths.map((width) => '-'.repeat(width))), ...rows.map(line)].join('\n');
}
