// Which matches look like they belong to one tournament. Pure: no database, nothing is written.
//
// Strong signals (pre-selected in a preview): a RefAssist tournament card, a phase or NK class text
// (not a cup), a tournament official on the forms, or an international competition. Two or more
// matches on one date and venue without any of these are only offered, never pre-selected.
//
// A proposal's ref is built from names and dates only: a preview is rolled back, so ids of records
// the run creates differ between the preview and the confirmation.

import { createHash } from 'node:crypto';
import type { CompetitionScope, Discipline } from '../../enums';
import { fill } from '../../i18n/format';
import { nl } from '../../i18n/nl';
import { cleanName, normalizeName } from '../../names';

export type Signal = 'card' | 'class' | 'official' | 'international' | 'same_day';

export interface Fact {
	matchId: string;
	seasonId: string;
	seasonLabel: string;
	date: string | null;
	venueId: string | null;
	venueName: string | null;
	discipline: Discipline | null;
	scope: CompetitionScope;
	/** The RefAssist tournament card whose dates hold the match. */
	card: { title: string; from: string | null; to: string | null } | null;
	/** The class or competition text as printed. */
	classText: string | null;
	/** Role labels of other people on the forms or card. */
	officials: readonly string[];
	international: { competitionId: string; name: string } | null;
}

export interface ExistingTournament {
	id: string;
	name: string;
	seasonId: string;
	discipline: string | null;
	competitionId: string | null;
	venueId: string | null;
	dates: readonly string[];
}

export interface Proposal {
	ref: string;
	/** The name a new tournament would get. */
	name: string;
	seasonId: string;
	discipline: Discipline | null;
	scope: CompetitionScope;
	venueId: string | null;
	competitionId: string | null;
	/** The tournament that is reused when there is one. */
	existingId: string | null;
	matches: { matchId: string; date: string | null; strong: boolean; signals: Signal[] }[];
}

/** Dates this close belong to the same tournament when the name is the same. */
const MAX_GAP_DAYS = 7;
const MAX_NAME = 120;
const PHASE = /poule ?fase|(halve|kwart)[ -]?finales?|\bfinales?\b/i;
const NK = /^nk\b/i;
const CUP = /\bcup\b/i;
const OFFICIAL = /bonds?gedelegeerde|locatie ?(leiding|leider)/i;

/** The tournament card with this title whose dates hold the date; only the title when none does. */
export function cardFor(
	cards: readonly NonNullable<Fact['card']>[],
	title: string,
	date: string
): NonNullable<Fact['card']> {
	return (
		cards.find(
			(card) =>
				card.title === title && (!card.from || card.from <= date) && (!card.to || date <= card.to)
		) ?? { title, from: null, to: null }
	);
}

/** Marks the first match of each proposal: the name of a new tournament is asked once, there. */
export function markNamed<T extends { proposalRef: string }>(
	suggestions: readonly T[]
): (T & { named: boolean })[] {
	const seen = new Set<string>();
	return suggestions.map((suggestion) => {
		const named = !seen.has(suggestion.proposalRef);
		seen.add(suggestion.proposalRef);
		return { ...suggestion, named };
	});
}

const days = (a: string, b: string) =>
	Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

function signalsOf(fact: Fact): Signal[] {
	const signals: Signal[] = [];
	if (fact.international) signals.push('international');
	if (fact.card) signals.push('card');
	const text = fact.classText ? cleanName(fact.classText) : '';
	if (text && !CUP.test(text) && (PHASE.test(text) || NK.test(text))) signals.push('class');
	if (fact.officials.some((role) => OFFICIAL.test(role))) signals.push('official');
	return signals;
}

/** The part of a class text before the phase: 'NK Jongens O16 - Poulefase' is 'NK Jongens O16'. */
function className(text: string): string {
	const whole = cleanName(text);
	const dash = whole.indexOf(' - ');
	return dash < 0 ? whole : whole.slice(0, dash);
}

const venueTitle = (venueName: string | null) =>
	venueName
		? fill(nl.tournaments.proposedName, { venue: venueName })
		: nl.tournaments.proposedDefault;

interface Group {
	/** Stable between runs: names and dates, no ids of records a run may create. */
	key: string;
	name: string;
	members: { fact: Fact; signals: Signal[] }[];
}

const datesOf = (group: Group) =>
	group.members.map((member) => member.fact.date).filter((date): date is string => !!date);

/** The group that already has a match of this season on this date and venue. */
const sameDay = (groups: readonly Group[], fact: Fact) =>
	groups.find((group) =>
		group.members.some(
			(member) =>
				fact.venueName !== null &&
				member.fact.seasonLabel === fact.seasonLabel &&
				member.fact.date === fact.date &&
				member.fact.venueName === fact.venueName
		)
	);

/** Adds to the group of this key with a date near enough, or starts one. */
function cluster(groups: Group[], key: string, name: string, fact: Fact, signals: Signal[]): void {
	const found = groups.find(
		(group) =>
			group.key.startsWith(`${key}|`) &&
			datesOf(group).some((date) => days(date, fact.date!) <= MAX_GAP_DAYS)
	);
	if (found) found.members.push({ fact, signals });
	else groups.push({ key: `${key}|${fact.date}`, name, members: [{ fact, signals }] });
}

function grouped(facts: readonly Fact[]): Group[] {
	const ordered = [...facts].sort(
		(a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.matchId.localeCompare(b.matchId)
	);
	const withSignals = ordered.map((fact) => ({ fact, signals: signalsOf(fact) }));
	const groups: Group[] = [];
	const officials: typeof withSignals = [];
	const rest: Fact[] = [];
	const exact = (key: string, name: string, member: (typeof withSignals)[number]) => {
		const found = groups.find((group) => group.key === key);
		if (found) found.members.push(member);
		else groups.push({ key, name, members: [member] });
	};

	for (const member of withSignals) {
		const { fact, signals } = member;
		const season = fact.seasonLabel;
		if (fact.international) {
			const { name } = fact.international;
			exact(`int|${season}|${normalizeName(name)}`, name, member);
		} else if (!fact.date) {
			continue;
		} else if (fact.card) {
			const { title, from, to } = fact.card;
			exact(`card|${season}|${normalizeName(title)}|${from}|${to}`, cleanName(title), member);
		} else if (signals.includes('class')) {
			const name = className(fact.classText!);
			cluster(groups, `class|${season}|${normalizeName(name)}`, name, fact, signals);
		} else if (signals.length > 0) officials.push(member);
		else rest.push(fact);
	}
	for (const { fact, signals } of officials) {
		const near = sameDay(groups, fact);
		if (near) near.members.push({ fact, signals });
		else {
			const venue = normalizeName(fact.venueName ?? '');
			cluster(
				groups,
				`official|${fact.seasonLabel}|${venue}`,
				venueTitle(fact.venueName),
				fact,
				signals
			);
		}
	}

	const loose = new Map<string, Fact[]>();
	for (const fact of rest) {
		if (!fact.venueName) continue;
		const near = sameDay(groups, fact);
		if (near) {
			near.members.push({ fact, signals: ['same_day'] });
			continue;
		}
		const key = `day|${fact.seasonLabel}|${normalizeName(fact.venueName)}|${fact.date}`;
		loose.set(key, [...(loose.get(key) ?? []), fact]);
	}
	for (const [key, members] of loose) {
		if (members.length < 2) continue;
		groups.push({
			key,
			name: venueTitle(members[0].venueName),
			members: members.map((fact) => ({ fact, signals: ['same_day'] }))
		});
	}
	return groups;
}

function reused(group: Group, existing: readonly ExistingTournament[]): string | null {
	const [{ fact }] = group.members;
	const dates = datesOf(group);
	const found = existing.find((tournament) => {
		if (tournament.seasonId !== fact.seasonId) return false;
		if (fact.international) {
			return tournament.competitionId === fact.international.competitionId;
		}
		if (tournament.discipline && fact.discipline && tournament.discipline !== fact.discipline) {
			return false;
		}
		const sameName =
			normalizeName(tournament.name) === normalizeName(group.name) &&
			tournament.dates.some((day) => dates.some((date) => days(day, date) <= MAX_GAP_DAYS));
		const sameDate =
			!!fact.venueId &&
			tournament.venueId === fact.venueId &&
			tournament.dates.some((day) => dates.includes(day));
		return sameName || sameDate;
	});
	return found?.id ?? null;
}

export function suggestTournaments(
	facts: readonly Fact[],
	existing: readonly ExistingTournament[]
): Proposal[] {
	return grouped(facts).map((group) => {
		const all = group.members.map((member) => member.fact);
		const [first] = all;
		return {
			ref: createHash('sha256').update(group.key).digest('hex').slice(0, 12),
			name: group.name.slice(0, MAX_NAME),
			seasonId: first.seasonId,
			discipline: all.find((fact) => fact.discipline)?.discipline ?? null,
			scope: first.international ? 'international' : first.scope,
			venueId: all.find((fact) => fact.venueId)?.venueId ?? null,
			competitionId: first.international?.competitionId ?? null,
			existingId: reused(group, existing),
			matches: group.members.map(({ fact, signals }) => ({
				matchId: fact.matchId,
				date: fact.date,
				strong: signals.some((signal) => signal !== 'same_day'),
				signals
			}))
		};
	});
}
