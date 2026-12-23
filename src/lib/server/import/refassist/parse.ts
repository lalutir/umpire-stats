// Reads a saved RefAssist appointments page (.htm). Only the cards (div.card-assignment) are read:
// data-matchid, the text of .ca-teams, .ca-meta and .ca-footer-role, and the fields found by their
// label. No other attribute and nothing outside the cards is read, so the token and account ids of
// the page never reach the database or a log. The page is never stored.
//
// The structure follows docs/IMPORT.md; the repository holds only generated pages. A
// card that cannot be read is failed with a reason and anything unexpected is flagged, not guessed.

import type { ChildNode } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import type { Discipline } from '../../../enums';
import { cleanName } from '../../../names';
import { amsterdamLocalToInstant, seasonLabelForDate } from '../../../time';
import type { Card, MatchCard, TournamentCard } from './types';

export class RefassistUploadError extends Error {
	constructor(readonly code: 'no_file' | 'not_html' | 'too_large' | 'no_cards') {
		super(code);
		this.name = 'RefassistUploadError';
	}
}

const MAX_CARDS = 1000;
const MAX_LINE = 160;
const MAX_LIST = 6;
/** A tournament card longer than this (a season-long one) names no tournament. */
const MAX_TOURNAMENT_DAYS = 31;

// Never read: code, form controls (they can hold tokens) and buttons (not part of a field).
const SKIPPED = new Set([
	'script',
	'style',
	'template',
	'noscript',
	'svg',
	'input',
	'select',
	'textarea',
	'button'
]);

// Parts of a real card that carry no appointment data: the card menu, the travel distance and the
// strip with report and message counters.
const SKIPPED_CLASSES = ['dropdown-wrapper', 'ca-footer-distance', 'ca-reports-info'];

const LABELS = {
	accommodatie: 'venue',
	poules: 'poules',
	"collega's": 'colleagues',
	locatie: 'location'
} as const;
type FieldName = (typeof LABELS)[keyof typeof LABELS];

type Section = 'teams' | 'meta' | 'role' | 'title' | null;

interface Line {
	text: string;
	section: Section;
	/** Which .ca-field holds the line, counted from 1; 0 outside every field. */
	field: number;
}

const SECTION_CLASSES: Record<string, Section> = {
	'ca-teams': 'teams',
	'ca-meta': 'meta',
	'ca-footer-role': 'role',
	'ca-title': 'title'
};

const classesOf = (node: ChildNode): string[] =>
	'attribs' in node ? (node.attribs.class ?? '').split(/\s+/) : [];

/** The text of a card as lines: every element starts and ends one, a comment does not. */
function linesOf(card: ChildNode): Line[] {
	const lines: Line[] = [];
	let buffer = '';
	let fieldCount = 0;
	const flush = (section: Section, field: number) => {
		const text = cleanName(buffer);
		if (text) lines.push({ text: text.slice(0, MAX_LINE), section, field });
		buffer = '';
	};
	const walk = (node: ChildNode, section: Section, field: number) => {
		if (node.type === 'text') {
			buffer += node.data;
			return;
		}
		if (!('children' in node)) return;
		if ('name' in node && SKIPPED.has(node.name)) return;
		const classes = classesOf(node);
		if (classes.some((name) => SKIPPED_CLASSES.includes(name))) return;
		flush(section, field);
		const inner = classes.map((name) => SECTION_CLASSES[name]).find(Boolean) ?? section;
		const innerField = classes.includes('ca-field') ? ++fieldCount : field;
		for (const child of node.children) walk(child, inner, innerField);
		flush(inner, innerField);
	};
	walk(card, null, 0);
	return lines;
}

function findCards(nodes: ChildNode[], found: ChildNode[]): ChildNode[] {
	for (const node of nodes) {
		if (classesOf(node).includes('card-assignment')) found.push(node);
		else if ('children' in node) findCards(node.children, found);
		if (found.length > MAX_CARDS) break;
	}
	return found;
}

/** The label a line starts with, and what follows it on the same line. */
function labelOf(line: string): { field: FieldName; value: string } | null {
	const text = line.replace(/\u2019/g, "'");
	const colon = text.indexOf(':');
	const head = (colon < 0 ? text : text.slice(0, colon)).trim().toLowerCase();
	if (!Object.hasOwn(LABELS, head)) return null;
	return {
		field: LABELS[head as keyof typeof LABELS],
		value: colon < 0 ? '' : line.slice(colon + 1).trim()
	};
}

/** The labelled fields, and the lines that belong to nothing. */
function fieldsOf(lines: Line[]) {
	const fields: Partial<Record<FieldName, string[]>> = {};
	const loose: string[] = [];
	let current: string[] | null = null;
	let currentField = 0;
	for (const { text, section, field } of lines) {
		if (section) {
			current = null;
			continue;
		}
		const label = labelOf(text);
		if (label) {
			current = fields[label.field] = label.value ? [label.value] : [];
			currentField = field;
		} else if (current && field === currentField) {
			if (current.length < MAX_LIST) current.push(text);
		} else {
			loose.push(text);
		}
	}
	return { fields, loose };
}

const MONTHS: Record<string, number> = {
	jan: 1,
	januari: 1,
	feb: 2,
	februari: 2,
	mrt: 3,
	maart: 3,
	apr: 4,
	april: 4,
	mei: 5,
	jun: 6,
	juni: 6,
	jul: 7,
	juli: 7,
	aug: 8,
	augustus: 8,
	sep: 9,
	sept: 9,
	september: 9,
	okt: 10,
	oktober: 10,
	nov: 11,
	november: 11,
	dec: 12,
	december: 12
};

const DATE = /(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/gi;
// 'za 20 - zo 21 jun 2026' and '30 mei t/m 1 jun 2026': the first day without its year.
const RANGE_START =
	/(\d{1,2})(?:\s+([a-z]+)\.?)?\s*(?:-|\u2013|t\/m|tot)\s*(?:[a-z]{2}\.?\s+)?\d{1,2}\s+[a-z]+\.?\s+\d{4}/i;

function isoDate(day: number, month: number | undefined, year: number): string | null {
	if (!month) return null;
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
	if (year < 2000 || year > 2100) return null;
	return date.toISOString().slice(0, 10);
}

function datesIn(text: string): string[] {
	return [...text.matchAll(DATE)].flatMap((found) => {
		const date = isoDate(Number(found[1]), MONTHS[found[2].toLowerCase()], Number(found[3]));
		return date ? [date] : [];
	});
}

function rangeOf(text: string): { from: string; to: string } | null {
	const dates = datesIn(text).sort();
	if (dates.length === 0) return null;
	const to = dates[dates.length - 1];
	let from = dates[0];
	const start = dates.length === 1 ? RANGE_START.exec(text) : null;
	if (start) {
		const month = start[2] ? MONTHS[start[2].toLowerCase()] : Number(to.slice(5, 7));
		const early = isoDate(Number(start[1]), month, Number(to.slice(0, 4)));
		if (early && early <= to) from = early;
	}
	return { from, to };
}

function teamsOf(lines: Line[]): string[] {
	return lines
		.filter((line) => line.section === 'teams')
		.flatMap((line) => line.text.split(/\s+vs\.?\s+/i))
		.map(cleanName)
		.filter((name) => name && !/^(vs\.?|-|\u2013)$/i.test(name));
}

const textOf = (lines: Line[], section: Section) =>
	lines
		.filter((line) => line.section === section)
		.map((line) => line.text)
		.join(' ');

const STATUS_WORDS = /kandida|voorlopig|voorbehoud|geannuleerd|afgelast|vervallen|uitgesteld/i;

function roleAndDiscipline(text: string) {
	const found = /\b(veld|zaal)\b/i.exec(text)?.[1]?.toLowerCase();
	const discipline: Discipline | null =
		found === 'veld' ? 'outdoor' : found === 'zaal' ? 'indoor' : null;
	const roleText = cleanName(
		text.replace(/\b(veld|zaal)\b/gi, ' ').replace(/[\u00b7\u2022|,/()-]+/g, ' ')
	);
	const role: MatchCard['role'] = /^scheidsrechter( [12])?$/i.test(roleText)
		? 'umpire'
		: /^reserve[ -]?scheidsrechter( [12])?$/i.test(roleText)
			? 'reserve'
			: null;
	return { discipline, role, roleText: roleText || null };
}

/** The pool letter is not part of the competition: 'Heren - 2e klasse - C'. */
const POOL = /\s+-\s+[A-Z]\d{0,2}$/;

function matchCard(matchId: string, lines: Line[], teams: string[], date: string): MatchCard {
	const { fields, loose } = fieldsOf(lines);
	const flags: string[] = [];
	const meta = textOf(lines, 'meta');

	const clock = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(meta);
	let time = clock ? `${clock[1].padStart(2, '0')}:${clock[2]}` : null;
	let kickoffAt: string | null = null;
	if (time) {
		const [year, month, day] = date.split('-').map(Number);
		const [hour, minute] = time.split(':').map(Number);
		try {
			kickoffAt = amsterdamLocalToInstant({ year, month, day, hour, minute });
		} catch {
			time = null;
		}
	}
	if (!time) flags.push('time_unknown');

	const { discipline, role, roleText } = roleAndDiscipline(textOf(lines, 'role'));
	if (!role) flags.push('unknown_role');
	if (!discipline) flags.push('discipline_unknown');
	const colleagues = (fields.colleagues ?? [])
		.flatMap((line) => line.split(','))
		.map(cleanName)
		.filter((name) => /\p{L}/u.test(name))
		.slice(0, MAX_LIST);
	const extra = [...loose, ...Object.values(fields).flat()].some((text) => STATUS_WORDS.test(text));
	if (extra || loose.some((text) => !/^(vs\.?|details?)$/i.test(text))) {
		flags.push('unknown_marker');
	}
	const poules = fields.poules?.[0] ?? null;

	return {
		kind: 'match',
		matchId,
		home: teams[0],
		away: teams[1],
		date,
		time,
		kickoffAt,
		season: seasonLabelForDate(date),
		role,
		roleText,
		discipline,
		venue: fields.venue?.[0] ?? null,
		address: fields.venue?.slice(1) ?? [],
		poules,
		competitionText: poules ? cleanName(poules.replace(POOL, '')) || null : null,
		tournament: null,
		colleagues,
		flags
	};
}

function tournamentCard(lines: Line[], teams: string[]): TournamentCard | null {
	const { fields, loose } = fieldsOf(lines);
	const title = teams[0] ?? (textOf(lines, 'title') || loose.find((l) => datesIn(l).length === 0));
	if (!title) return null;
	const range = rangeOf(textOf(lines, 'meta')) ?? rangeOf(loose.join(' '));
	return {
		kind: 'tournament',
		title,
		from: range?.from ?? null,
		to: range?.to ?? null,
		location: fields.location?.[0] ?? null
	};
}

function readCard(node: ChildNode): Card {
	const lines = linesOf(node);
	const teams = teamsOf(lines);
	const rawId = 'attribs' in node ? node.attribs['data-matchid'] : undefined;
	const matchId = rawId && /^\d{1,20}$/.test(rawId.trim()) ? rawId.trim() : null;
	const date = datesIn(textOf(lines, 'meta'))[0] ?? null;
	const failed = (code: 'no_id' | 'no_teams' | 'no_date'): Card => ({
		kind: 'failed',
		code,
		matchId,
		home: teams[0] ?? null,
		away: teams[1] ?? null,
		date
	});
	// A tournament card has no id and one title instead of two teams.
	if (rawId === undefined && teams.length < 2) {
		return tournamentCard(lines, teams) ?? failed('no_id');
	}
	if (!matchId) return failed('no_id');
	if (teams.length !== 2) return failed('no_teams');
	if (!date) return failed('no_date');
	return matchCard(matchId, lines, teams, date);
}

const daysBetween = (from: string, to: string) =>
	(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/** Gives every match the name of the shortest tournament whose dates hold it. */
function nameTournaments(cards: Card[]): void {
	const tournaments = cards
		.filter((card): card is TournamentCard => card.kind === 'tournament')
		.flatMap(({ title, from, to }) =>
			from && to && daysBetween(from, to) < MAX_TOURNAMENT_DAYS
				? [{ title, from, to, days: daysBetween(from, to) }]
				: []
		)
		.sort((a, b) => a.days - b.days);
	for (const card of cards) {
		if (card.kind !== 'match') continue;
		card.tournament =
			tournaments.find((t) => card.date >= t.from && card.date <= t.to)?.title ?? null;
	}
}

/** The cards of the page, in page order. Throws RefassistUploadError for a page without any. */
export function parseRefassist(html: string): Card[] {
	const nodes = findCards(parseDocument(html).children, []);
	if (nodes.length === 0) throw new RefassistUploadError('no_cards');
	if (nodes.length > MAX_CARDS) throw new RefassistUploadError('too_large');
	const seen = new Set<string>();
	const cards = nodes.map((node): Card => {
		const card = readCard(node);
		if (card.kind !== 'match') return card;
		if (seen.has(card.matchId)) {
			const { matchId, home, away, date } = card;
			return { kind: 'failed', code: 'duplicate_card', matchId, home, away, date };
		}
		seen.add(card.matchId);
		return card;
	});
	nameTournaments(cards);
	return cards;
}
