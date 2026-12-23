// The verification report of an applied Excel run (docs/IMPORT.md, docs/EXCEL-LAYOUT.md): numbers
// recomputed from the database for the matches of the run, set beside what the Totaal sheets of the
// same file showed. Nothing is stored; the report is computed when it is viewed, from the raw rows
// the run kept (the Totaal cells included) and the live matches and grades.
//
// A Totaal value is found formula first: =AVERAGE(Nationaal!C3:C27) names the sheet, the column
// (mapped back to a field through the header of the data sheet) and the rows it covers. A value
// typed over its formula, or a pivot-like label with a number next to it, is found by its label.
// Statuses: ok (equal), differs (both numbers shown), known_exception (a range that stops short of
// the last rows, reproduced from the rows it does cover) and not_found (the sheet has no such value:
// reported, never a failure). The (blank) partner and the Eindtotaal row of the partner table are
// ignored.

import { and, inArray, isNull } from 'drizzle-orm';
import type { ImportRunStatus, MatchScope } from '../../../enums';
import { cleanName } from '../../../names';
import type { AppDatabase } from '../../db/client';
import { match, matchGrade, tournamentGrade } from '../../db/schema';
import { loadPersonEntries, NameIndex } from '../entities';
import { getRun, RunStateError, type RowRow } from '../runs';
import { columnNumber } from '../xlsx/read';
import { isSheetGradeSource, type SheetGradeSource } from './grades';
import type { ExcelField, RawCell, RawExcelRow, RawMatchRow } from './types';

export const METRICS = [
	'matches',
	'cards_green',
	'cards_yellow',
	'cards_red',
	'cijfer',
	'grade_self',
	'grade_partner',
	'grade_coach',
	'grade_home_team',
	'grade_away_team'
] as const;
export type MetricKey = (typeof METRICS)[number];

export type CheckStatus = 'ok' | 'differs' | 'known_exception' | 'not_found';

/** Two numbers closer than this are the same: a sheet shows averages to full precision, but rounds. */
export const VERIFY_TOLERANCE = 0.005;

export interface MetricCheck {
	metric: MetricKey;
	status: CheckStatus;
	/** The value the Totaal sheet showed; null when it shows none. */
	sheet: number | null;
	/** Where it was found, e.g. 'Totaal nationaal!C3'. */
	cell: string | null;
	/** The formula text of that cell; null for a typed value. */
	formula: string | null;
	/** Recomputed from the database over every match of the run in this scope; null when nothing counts. */
	computed: number | null;
	/** A range that stops short of the last rows ('B3:B21'): the number it reproduces from its rows. */
	range: string | null;
	reproduced: number | null;
}

export interface PartnerCheck {
	name: string;
	sheet: number | null;
	computed: number;
	status: 'ok' | 'differs' | 'not_found';
}

export interface ScopeReport {
	scope: MatchScope;
	/** Matches of the run that are live now. */
	matches: number;
	/** Did the workbook have a Totaal sheet for this scope? */
	totalsFound: boolean;
	checks: MetricCheck[];
	/** Did the Totaal sheet have a partner table (Rijlabels)? */
	partnersFound: boolean;
	partners: PartnerCheck[];
}

/** What is listed next to the numbers: known deviations that are not a check of their own. */
export interface ReportNote {
	code: 'blank_partner' | 'tournament_weighting';
	scope: MatchScope;
	/** blank_partner: the count the sheet gave '(blank)'. tournament_weighting: its Cijfer average. */
	sheet: number | null;
	/** tournament_weighting: the mean of the tournament grades, each counted once. */
	value: number | null;
}

export interface VerificationReport {
	runId: string;
	scopes: ScopeReport[];
	notes: ReportNote[];
	summary: Record<CheckStatus, number>;
}

// --- The matches of the run ----------------------------------------------------------------------

interface Entry {
	scope: MatchScope;
	sheetRow: number;
	seasonId: string;
	competitionId: string | null;
	partnerId: string | null;
	cards: { green: number | null; yellow: number | null; red: number | null };
	legacy: number | null;
	grades: Partial<Record<SheetGradeSource, number>>;
}

const CHUNK = 500;

function chunks<T>(values: T[]): T[][] {
	const out: T[][] = [];
	for (let at = 0; at < values.length; at += CHUNK) out.push(values.slice(at, at + CHUNK));
	return out;
}

function parseRaw(row: RowRow): RawExcelRow | null {
	try {
		return JSON.parse(row.rawJson) as RawExcelRow;
	} catch {
		return null;
	}
}

interface Loaded {
	entries: Entry[];
	/** Every match row of the sheet per scope, also the ones that were not written (shifted, failed). */
	sheetRows: Record<MatchScope, number[]>;
	columns: Partial<Record<MatchScope, RawMatchRow['columns']>>;
	totals: Array<{ sheet: string; sheetRow: number; cells: RawCell[] }>;
}

function load(db: AppDatabase, rows: RowRow[]): Loaded {
	const sheetRows: Loaded['sheetRows'] = { national: [], international: [] };
	const columns: Loaded['columns'] = {};
	const totals: Loaded['totals'] = [];
	const byMatch = new Map<string, { scope: MatchScope; sheetRow: number }>();

	for (const row of rows) {
		const raw = parseRaw(row);
		if (!raw) continue;
		if (raw.kind === 'totals') {
			totals.push({ sheet: raw.sheet, sheetRow: raw.sheetRow, cells: raw.cells });
		} else if (raw.kind === 'match') {
			sheetRows[raw.scope].push(raw.sheetRow);
			columns[raw.scope] ??= raw.columns;
			if (row.matchId) byMatch.set(row.matchId, { scope: raw.scope, sheetRow: raw.sheetRow });
		}
	}

	const ids = [...byMatch.keys()];
	const entries = new Map<string, Entry>();
	for (const part of chunks(ids)) {
		for (const m of db
			.select()
			.from(match)
			.where(and(inArray(match.id, part), isNull(match.deletedAt)))
			.all()) {
			const where = byMatch.get(m.id)!;
			entries.set(m.id, {
				scope: where.scope,
				sheetRow: where.sheetRow,
				seasonId: m.seasonId,
				competitionId: m.competitionId,
				partnerId: m.partnerId,
				cards: { green: m.cardsGreen, yellow: m.cardsYellow, red: m.cardsRed },
				legacy: m.legacyOverallGrade,
				grades: {}
			});
		}
		for (const grade of db
			.select()
			.from(matchGrade)
			.where(and(inArray(matchGrade.matchId, part), isNull(matchGrade.deletedAt)))
			.all()) {
			if (!isSheetGradeSource(grade.source)) continue;
			const entry = entries.get(grade.matchId);
			if (entry) entry.grades[grade.source] = grade.score10;
		}
	}
	return { entries: [...entries.values()], sheetRows, columns, totals };
}

// --- Measuring ------------------------------------------------------------------------------------

/** What a COUNT or COUNTA formula counts: every match, the filled Cijfer cells, the filled partners. */
type Counting = 'matches' | 'cijfer' | 'partner';

function mean(values: number[]): number | null {
	return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function measure(metric: MetricKey, entries: Entry[], counting: Counting = 'matches'): number | null {
	const present = <T>(values: Array<T | null | undefined>): T[] =>
		values.filter((value): value is T => value !== null && value !== undefined);
	switch (metric) {
		case 'matches':
			if (counting === 'cijfer') return present(entries.map((entry) => entry.legacy)).length;
			if (counting === 'partner') return present(entries.map((entry) => entry.partnerId)).length;
			return entries.length;
		case 'cards_green':
		case 'cards_yellow':
		case 'cards_red': {
			const color = metric.slice('cards_'.length) as 'green' | 'yellow' | 'red';
			return present(entries.map((entry) => entry.cards[color])).reduce((sum, n) => sum + n, 0);
		}
		case 'cijfer':
			return mean(present(entries.map((entry) => entry.legacy)));
		default: {
			const source = metric.slice('grade_'.length) as SheetGradeSource;
			return mean(present(entries.map((entry) => entry.grades[source])));
		}
	}
}

// --- Finding the Totaal values --------------------------------------------------------------------

interface SheetValue {
	metric: MetricKey;
	counting: Counting;
	value: number;
	cell: string;
	formula: string | null;
	/** The rows a formula covers; null for a value found by its label. */
	range: { first: number; last: number; text: string } | null;
}

function scopeOfSheet(name: string): MatchScope | null {
	const text = cleanName(name).toLowerCase();
	if (text.includes('internationaal')) return 'international';
	if (text.includes('nationaal')) return 'national';
	return null;
}

const FORMULA =
	/^\s*=?\s*(AVERAGE|SUM|COUNT|COUNTA)\(\s*(?:'([^']+)'|([A-Za-z0-9_.]+))!\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\s*\)\s*$/i;

function metricOfField(fn: string, field: ExcelField): { metric: MetricKey; counting: Counting } | null {
	if (fn === 'AVERAGE') {
		if (field === 'cijfer') return { metric: 'cijfer', counting: 'matches' };
		if (isSheetGradeSource(field)) {
			return { metric: `grade_${field}`, counting: 'matches' };
		}
		return null;
	}
	if (fn === 'SUM') {
		if (field === 'green' || field === 'yellow' || field === 'red') {
			return { metric: `cards_${field}` as MetricKey, counting: 'matches' };
		}
		return null;
	}
	if (field === 'cijfer') return { metric: 'matches', counting: 'cijfer' };
	if (field === 'seq') return { metric: 'matches', counting: 'matches' };
	if (field === 'partnerName') return { metric: 'matches', counting: 'partner' };
	return null;
}

const LABELS: Record<string, MetricKey> = {
	'gemiddeld cijfer': 'cijfer',
	'gemiddelde cijfer': 'cijfer',
	cijfer: 'cijfer',
	zelf: 'grade_self',
	collega: 'grade_partner',
	scheidsrechterscoach: 'grade_coach',
	coach: 'grade_coach',
	thuisploeg: 'grade_home_team',
	uitploeg: 'grade_away_team',
	'groene kaarten': 'cards_green',
	'gele kaarten': 'cards_yellow',
	'rode kaarten': 'cards_red',
	'aantal wedstrijden': 'matches',
	wedstrijden: 'matches'
};

function labelOf(value: unknown): string {
	return typeof value === 'string' ? cleanName(value).toLowerCase() : '';
}

/** Totaal values of one scope: by formula first, then by the label next to a number. */
function findSheetValues(
	loaded: Loaded,
	scope: MatchScope
): { values: Map<MetricKey, SheetValue>; sheetFound: boolean } {
	const fieldOfLetter = new Map<string, ExcelField>();
	for (const [field, letter] of Object.entries(loaded.columns[scope] ?? {})) {
		fieldOfLetter.set(letter as string, field as ExcelField);
	}
	const values = new Map<MetricKey, SheetValue>();
	const totals = loaded.totals
		.filter((row) => scopeOfSheet(row.sheet) === scope)
		.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.sheetRow - b.sheetRow);

	for (const row of totals) {
		for (const cell of row.cells) {
			if (cell.f === null || typeof cell.v !== 'number') continue;
			const parsed = FORMULA.exec(cell.f);
			if (!parsed) continue;
			const [, fn, quoted, plain, firstCol, firstRow, lastCol, lastRow] = parsed;
			if (scopeOfSheet(quoted ?? plain) !== scope || firstCol.toUpperCase() !== lastCol.toUpperCase()) {
				continue;
			}
			const field = fieldOfLetter.get(firstCol.toUpperCase());
			const found = field ? metricOfField(fn.toUpperCase(), field) : null;
			if (!found || values.has(found.metric)) continue;
			values.set(found.metric, {
				...found,
				value: cell.v,
				cell: `${row.sheet}!${cell.c}${row.sheetRow}`,
				formula: cell.f,
				range: {
					first: Number(firstRow),
					last: Number(lastRow),
					text: `${firstCol.toUpperCase()}${firstRow}:${lastCol.toUpperCase()}${lastRow}`
				}
			});
		}
	}

	for (const row of totals) {
		const cells = [...row.cells].sort((a, b) => columnNumber(a.c) - columnNumber(b.c));
		for (let at = 0; at < cells.length; at += 1) {
			const metric = LABELS[labelOf(cells[at].v)];
			if (!metric || values.has(metric)) continue;
			const number = cells.slice(at + 1).find((cell) => typeof cell.v === 'number');
			if (!number) continue;
			values.set(metric, {
				metric,
				counting: 'matches',
				value: number.v as number,
				cell: `${row.sheet}!${number.c}${row.sheetRow}`,
				formula: number.f,
				range: null
			});
			break;
		}
	}
	return { values, sheetFound: totals.length > 0 };
}

interface PivotRow {
	label: string;
	count: number;
}

/** The partner table of a Totaal sheet: the rows under 'Rijlabels', up to 'Eindtotaal'. Null when there is none. */
function findPartnerTable(loaded: Loaded, scope: MatchScope): PivotRow[] | null {
	const rows = loaded.totals
		.filter((row) => scopeOfSheet(row.sheet) === scope)
		.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.sheetRow - b.sheetRow);
	let table: PivotRow[] | null = null;
	let sheet: string | null = null;
	let labelColumn = 0;
	let active = false;
	for (const row of rows) {
		const cells = [...row.cells].sort((a, b) => columnNumber(a.c) - columnNumber(b.c));
		const header = cells.find((cell) => labelOf(cell.v) === 'rijlabels');
		if (header) {
			table ??= [];
			sheet = row.sheet;
			labelColumn = columnNumber(header.c);
			active = true;
			continue;
		}
		if (!active || sheet !== row.sheet || !table) continue;
		const label = cells.find((cell) => columnNumber(cell.c) === labelColumn);
		const text = typeof label?.v === 'string' ? cleanName(label.v) : '';
		if (!text) continue;
		if (text.toLowerCase() === 'eindtotaal') {
			active = false;
			continue;
		}
		const count = cells.find((cell) => columnNumber(cell.c) > labelColumn && typeof cell.v === 'number');
		table.push({ label: text, count: (count?.v as number | undefined) ?? 0 });
	}
	return table;
}

// --- The report -----------------------------------------------------------------------------------

function same(a: number, b: number): boolean {
	return Math.abs(a - b) <= VERIFY_TOLERANCE;
}

function checkOf(
	metric: MetricKey,
	entries: Entry[],
	allSheetRows: number[],
	found: SheetValue | undefined
): MetricCheck | null {
	const computed = measure(metric, entries, found?.counting);
	if (!found) {
		return computed === null
			? null
			: {
					metric,
					status: 'not_found',
					sheet: null,
					cell: null,
					formula: null,
					computed,
					range: null,
					reproduced: null
				};
	}
	const base = {
		metric,
		sheet: found.value,
		cell: found.cell,
		formula: found.formula,
		computed,
		range: null as string | null,
		reproduced: null as number | null
	};
	if (computed !== null && same(found.value, computed)) return { ...base, status: 'ok' };

	// A hard-coded range that stops short of the last rows (=AVERAGE(Nationaal!B3:B21) with data to
	// row 27): the sheet is right about the rows it covers. Listed as a known exception when the
	// number is reproduced from just those rows.
	const range = found.range;
	if (range && allSheetRows.length > 0) {
		const covers = range.first <= Math.min(...allSheetRows) && range.last >= Math.max(...allSheetRows);
		if (!covers) {
			const inRange = entries.filter((entry) => entry.sheetRow >= range.first && entry.sheetRow <= range.last);
			const reproduced = measure(metric, inRange, found.counting);
			const shown = { ...base, range: range.text, reproduced };
			if (reproduced !== null && same(found.value, reproduced)) {
				return { ...shown, status: 'known_exception' };
			}
			return { ...shown, status: 'differs' };
		}
	}
	return { ...base, status: 'differs' };
}

function tournamentMean(db: AppDatabase, entries: Entry[]): number | null {
	const pairs = new Set(
		entries
			.filter((entry) => entry.competitionId)
			.map((entry) => `${entry.competitionId}|${entry.seasonId}`)
	);
	if (pairs.size === 0) return null;
	const competitionIds = [...new Set([...pairs].map((pair) => pair.split('|')[0]))];
	const grades = db
		.select()
		.from(tournamentGrade)
		.where(and(inArray(tournamentGrade.competitionId, competitionIds), isNull(tournamentGrade.deletedAt)))
		.all()
		.filter((grade) => pairs.has(`${grade.competitionId}|${grade.seasonId}`));
	return mean(grades.map((grade) => grade.score10));
}

/**
 * The partner table of a Totaal sheet against the matches of each person: every name of the sheet,
 * then the persons the sheet does not list. `blank` is the count the sheet gave '(blank)'.
 */
function checkPartners(
	table: PivotRow[] | null,
	entries: Entry[],
	people: NameIndex
): { partners: PartnerCheck[]; blank: number | null } {
	const counted = new Map<string, number>();
	for (const entry of entries) {
		if (entry.partnerId) counted.set(entry.partnerId, (counted.get(entry.partnerId) ?? 0) + 1);
	}
	const partners: PartnerCheck[] = [];
	const seen = new Set<string>();
	let blank: number | null = null;
	for (const line of table ?? []) {
		if (line.label.toLowerCase() === '(blank)') {
			blank = line.count;
			continue;
		}
		const person = people.find(line.label);
		if (person) seen.add(person.id);
		const computed = person ? (counted.get(person.id) ?? 0) : 0;
		partners.push({
			name: person?.displayName ?? line.label,
			sheet: line.count,
			computed,
			status: computed === line.count ? 'ok' : 'differs'
		});
	}
	if (table) {
		const nameOf = new Map(people.before.map((entry) => [entry.id, entry.displayName]));
		for (const [id, count] of counted) {
			if (!seen.has(id)) {
				partners.push({ name: nameOf.get(id) ?? id, sheet: null, computed: count, status: 'not_found' });
			}
		}
	}
	partners.sort((a, b) => b.computed - a.computed || a.name.localeCompare(b.name));
	return { partners, blank };
}

/**
 * The report of an applied Excel run. Throws RunNotFoundError for an unknown run and RunStateError
 * for a run that is not applied (a preview has no matches yet, an undone run has none left).
 */
export function verifyExcelRun(db: AppDatabase, runId: string): VerificationReport {
	const { run, rows } = getRun(db, runId, 'excel');
	if (run.status !== 'applied') throw new RunStateError(runId, run.status as ImportRunStatus, 'applied');
	const loaded = load(db, rows);
	const people = new NameIndex(loadPersonEntries(db));

	const scopes: ScopeReport[] = [];
	const notes: ReportNote[] = [];
	for (const scope of ['national', 'international'] as const) {
		if (loaded.sheetRows[scope].length === 0) continue;
		const entries = loaded.entries.filter((entry) => entry.scope === scope);
		const { values, sheetFound } = findSheetValues(loaded, scope);
		const checks = METRICS.map((metric) =>
			checkOf(metric, entries, loaded.sheetRows[scope], values.get(metric))
		).filter((check): check is MetricCheck => check !== null);

		const table = findPartnerTable(loaded, scope);
		const { partners, blank } = checkPartners(table, entries, people);
		if (blank !== null) notes.push({ code: 'blank_partner', scope, sheet: blank, value: null });

		if (scope === 'international') {
			const weighted = tournamentMean(db, entries);
			if (weighted !== null) {
				notes.push({
					code: 'tournament_weighting',
					scope,
					sheet: values.get('cijfer')?.value ?? null,
					value: weighted
				});
			}
		}

		scopes.push({
			scope,
			matches: entries.length,
			totalsFound: sheetFound,
			checks,
			partnersFound: table !== null,
			partners
		});
	}

	const summary: Record<CheckStatus, number> = { ok: 0, differs: 0, known_exception: 0, not_found: 0 };
	for (const scope of scopes) {
		for (const { status } of [...scope.checks, ...scope.partners]) summary[status] += 1;
	}
	return { runId, scopes, notes, summary };
}
