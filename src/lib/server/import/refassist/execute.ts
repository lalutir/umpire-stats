// The match and write steps of the RefAssist import. Like the other importers, one function serves
// the preview (rolled back) and the confirmation (ADR 0006). Every change to a match is a revision
// with reason 'import'; nothing is deleted.
//
// A card finds its match in this order (ADR 0009):
//   1. (source 'refassist', match id);
//   2. the ledger: the match an earlier applied run named for this id (ledger.ts);
//   3. the only live match with the same date, home and away team (from a PDF or entered by hand),
//      an equal kick-off first; more than one needs the owner's choice;
//   4. an Excel match without date or teams of the same season and partner, only when chosen;
//   5. otherwise a new match.
// An existing match only gets its empty fields filled. A date, kick-off, venue, round, status, team,
// partner, discipline or role that differs is listed and written only with row.<ref>=apply.
// A card without a match of its own that is not a recognised umpire appointment (reserve, unknown
// role or unrecognised marker) is only imported when the owner asks for it.

import { and, eq, inArray, isNull } from 'drizzle-orm';
import { describeError } from '../../errors';
import type { MatchStatus } from '../../../enums';
import { cleanName, normalizeName } from '../../../names';
import { amsterdamDate, formatLocalDateTime } from '../../../time';
import {
	createMatch,
	restoreMatch,
	updateMatch,
	type MatchPatch,
	type MatchRow,
	type WriteOptions
} from '../../db/matches';
import { latestRevision, type DbTransaction } from '../../db/revisions';
import { competition, importRun, match, season, venue } from '../../db/schema';
import { applyEvents, journalLinks, type EventInput } from '../../tournaments/apply';
import { cardFor } from '../../tournaments/suggest';
import { splitCompetition } from '../competition-split';
import {
	findOrCreateCompetition,
	findOrCreateSeason,
	findOrCreateVenue,
	findVenue,
	initialsMatch,
	loadPersonEntries,
	loadTeamEntries,
	NameIndex,
	type NameKind
} from '../entities';
import { hash12, nameRefId, resolveName, takeNameOps, type NameRun } from '../execute';
import { InvalidDecisionError, type Decisions, type Op } from '../types';
import { loadRefassistLedger } from './ledger';
import type {
	CardDiff,
	LinkOption,
	MatchCard,
	RefassistInputRow,
	RefassistOutcome,
	RefassistRowOutcome,
	RefassistTotals
} from './types';

export interface RefassistExecuteInput {
	rows: RefassistInputRow[];
	decisions: Decisions;
	now: string;
	userId: string | null;
}

/** Most Excel matches offered for one card. */
const MAX_EXCEL_OPTIONS = 30;
// Street - 1234 AB City: the city is what follows the postcode.
const CITY = /\b\d{4}\s?[A-Z]{2}\s+(.+)$/;

interface Run extends NameRun {
	userId: string | null;
	/** Matches a card of this run belongs to. */
	claimed: Set<string>;
	ledger: Map<string, string>;
	/** The match ids on the page, failed cards included. */
	uploaded: Set<string>;
	outcome: RefassistOutcome;
}

interface Split {
	ref: string;
	competition: string | null;
	round: string | null;
}

interface Item {
	input: RefassistInputRow;
	card: MatchCard;
	ref: string;
	row: RefassistRowOutcome;
	split: Split;
	/** Found by match id or ledger (deleted or not). */
	identity: MatchRow | null;
	/** The match with the same fixture and kick-off, set aside before the other cards look. */
	preferred: string | null;
}

export function cardRef(matchId: string): string {
	return hash12(matchId);
}

function competitionRef(seasonLabel: string, name: string): string {
	return hash12(`competition:${seasonLabel}|${normalizeName(name)}`);
}

// --- Reading -------------------------------------------------------------------------------------

function matchById(tx: DbTransaction, id: string): MatchRow | null {
	return tx.select().from(match).where(eq(match.id, id)).get() ?? null;
}

/** The record a printed name stands for without creating anything: spelling, alias or choice. */
function peek(run: Run, kind: NameKind, printed: string | undefined): string | null {
	if (!printed) return null;
	const index = kind === 'person' ? run.persons : run.teams;
	const found = index.find(printed);
	if (found) return found.id;
	const decision = run.decisions.names[nameRefId(kind, printed)];
	return index.candidates(printed).some((c) => c.id === decision) ? decision : null;
}

/** Creates the record or remembers the chosen spelling, and journals what that wrote. */
function resolve(run: Run, kind: NameKind, printed: string, ops: Op[]): string {
	const name = resolveName(run, kind, printed);
	ops.push(...takeNameOps(run, name));
	return name.entityId!;
}

/** The live matches on the card's date between its two teams that this card could be. */
function fixtureMatches(run: Run, card: MatchCard): MatchRow[] {
	const home = peek(run, 'team', card.home);
	const away = peek(run, 'team', card.away);
	if (!home || !away) return [];
	return run.tx
		.select()
		.from(match)
		.where(
			and(
				eq(match.matchDate, card.date),
				eq(match.homeTeamId, home),
				eq(match.awayTeamId, away),
				isNull(match.deletedAt)
			)
		)
		.all()
		.filter(
			(row) =>
				!run.claimed.has(row.id) &&
				// The match of another card on this page belongs to that card.
				!(row.source === 'refassist' && run.uploaded.has(row.externalId ?? ''))
		);
}

/** Excel matches without a date of the card's season whose partner is the card's first colleague. */
function excelMatches(run: Run, card: MatchCard): MatchRow[] {
	const printed = card.colleagues[0];
	if (!printed || card.date > amsterdamDate(run.now)) return [];
	const key = normalizeName(printed);
	const chosen = peek(run, 'person', printed);
	const partners = new Set(
		loadPersonEntries(run.tx)
			.filter(
				(entry) =>
					entry.id === chosen ||
					entry.keys.some((other) => other === key || initialsMatch(printed, other))
			)
			.map((entry) => entry.id)
	);
	if (partners.size === 0) return [];
	const linked = new Set(run.ledger.values());
	return run.tx
		.select({ row: match })
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.where(
			and(
				eq(season.label, card.season),
				eq(match.source, 'excel'),
				eq(match.scope, 'national'),
				isNull(match.matchDate),
				isNull(match.deletedAt),
				inArray(match.partnerId, [...partners])
			)
		)
		.all()
		.map((found) => found.row)
		.filter((row) => !run.claimed.has(row.id) && !linked.has(row.id))
		.sort((a, b) => (a.seqInSeason ?? 0) - (b.seqInSeason ?? 0))
		.slice(0, MAX_EXCEL_OPTIONS);
}

function describe(run: Run, row: MatchRow, kind: LinkOption['kind']): LinkOption {
	const name = (index: NameIndex, id: string | null) =>
		id ? (index.before.find((entry) => entry.id === id)?.displayName ?? null) : null;
	return {
		matchId: row.id,
		kind,
		date: row.matchDate,
		kickoffAt: row.kickoffAt,
		seq: row.seqInSeason,
		home: name(run.teams, row.homeTeamId),
		away: name(run.teams, row.awayTeamId),
		partnerName: name(run.persons, row.partnerId)
	};
}

/** Only what an undone RefAssist run hid may come back; a match the owner deleted stays deleted. */
function hiddenByUndo(tx: DbTransaction, row: MatchRow): boolean {
	return (
		row.source === 'refassist' &&
		!!tx
			.select({ id: importRun.id })
			.from(importRun)
			.where(
				and(
					eq(importRun.source, 'refassist'),
					eq(importRun.status, 'undone'),
					eq(importRun.updatedAt, row.deletedAt!)
				)
			)
			.get()
	);
}

/** Why a card without a match of its own is left out unless the owner includes it. */
function heldBack(card: MatchCard): 'reserve' | 'unknown_role' | 'flagged' | null {
	if (card.role !== 'umpire') return card.role === 'reserve' ? 'reserve' : 'unknown_role';
	// Such a marker may say the appointment was cancelled or is only a candidacy.
	return card.flags.includes('unknown_marker') ? 'flagged' : null;
}

/** Is the printed partner another spelling of this person? Aliases and initials count. */
function samePerson(run: Run, printed: string, id: string): boolean {
	if (peek(run, 'person', printed) === id) return true;
	const entry = run.persons.before.find((person) => person.id === id);
	return !!entry && entry.keys.some((key) => initialsMatch(printed, key));
}

function statusOf(card: MatchCard, now: string): MatchStatus {
	const past = card.kickoffAt ? card.kickoffAt <= now : card.date < amsterdamDate(now);
	return past ? 'played' : 'scheduled';
}

// --- Writing -------------------------------------------------------------------------------------

function writeOptions(run: Run): WriteOptions {
	return { now: () => run.now, changedBy: run.userId, reason: 'import' };
}

/** The competition of this name in the season; a new one is listed with the scope chosen for it. */
function competitionFor(run: Run, name: string, seasonId: string, seasonLabel: string): string {
	const ref = competitionRef(seasonLabel, name);
	const scope = run.decisions.scope?.[ref] ?? 'national';
	const known = run.tx
		.select({ name: competition.name, scope: competition.scope })
		.from(competition)
		.where(and(eq(competition.seasonId, seasonId), isNull(competition.deletedAt)))
		.all()
		.some((row) => row.scope !== 'international' && normalizeName(row.name) === normalizeName(name));
	if (!known && !run.outcome.competitions.some((entry) => entry.ref === ref)) {
		run.outcome.competitions.push({ ref, name, season: seasonLabel, scope });
	}
	return findOrCreateCompetition(run.tx, name, seasonId, run.now, scope);
}

function venueFor(run: Run, card: MatchCard): string {
	const city = card.address.map((line) => CITY.exec(line)?.[1]?.trim()).find(Boolean) ?? null;
	return findOrCreateVenue(run.tx, card.venue!, city, run.now);
}

function createNew(run: Run, item: Item, ops: Op[]): MatchRow {
	const { card, split } = item;
	const tx = run.tx;
	const seasonId = findOrCreateSeason(tx, card.season, run.now);
	const partner = card.colleagues[0];
	const created = createMatch(
		tx,
		{
			seasonId,
			scope: 'national',
			matchDate: card.date,
			kickoffAt: card.kickoffAt,
			discipline: card.discipline,
			role: card.role ?? 'other',
			competitionId: split.competition
				? competitionFor(run, split.competition, seasonId, card.season)
				: null,
			classLabel: card.competitionText,
			round: split.round,
			homeTeamId: resolve(run, 'team', card.home, ops),
			awayTeamId: resolve(run, 'team', card.away, ops),
			venueId: card.venue ? venueFor(run, card) : null,
			partnerId: partner ? resolve(run, 'person', partner, ops) : null,
			status: statusOf(card, run.now),
			source: 'refassist',
			externalId: card.matchId
		},
		writeOptions(run)
	);
	ops.push({ op: 'match_created', matchId: created.id });
	return created;
}

/** The fields of the match that say something else than the card. */
function differences(run: Run, item: Item, current: MatchRow): CardDiff[] {
	const { card, split } = item;
	const diffs: CardDiff[] = [];
	const moved =
		(current.matchDate !== null && current.matchDate !== card.date) ||
		(current.kickoffAt !== null &&
			card.kickoffAt !== null &&
			current.kickoffAt !== card.kickoffAt);
	if (moved) {
		diffs.push({
			field: 'date',
			before: current.kickoffAt ? formatLocalDateTime(current.kickoffAt) : current.matchDate,
			after: card.kickoffAt ? formatLocalDateTime(card.kickoffAt) : card.date
		});
	}
	if (current.venueId && card.venue && findVenue(run.tx, card.venue)?.id !== current.venueId) {
		const stored = run.tx.select().from(venue).where(eq(venue.id, current.venueId)).get();
		diffs.push({ field: 'venue', before: stored?.name ?? null, after: card.venue });
	}
	if (current.round && split.round && normalizeName(current.round) !== normalizeName(split.round)) {
		diffs.push({ field: 'round', before: current.round, after: split.round });
	}
	const status = statusOf(card, run.now);
	if (
		(current.status === 'scheduled' && status === 'played') ||
		(current.status === 'cancelled' && status === 'scheduled')
	) {
		diffs.push({ field: 'status', before: current.status, after: status });
	}
	const nameOf = (index: NameIndex, id: string) =>
		index.before.find((entry) => entry.id === id)?.displayName ?? null;
	for (const side of ['home', 'away'] as const) {
		const id = current[`${side}TeamId`];
		if (id && peek(run, 'team', card[side]) !== id) {
			diffs.push({ field: side, before: nameOf(run.teams, id), after: card[side] });
		}
	}
	const partner = card.colleagues[0];
	if (current.partnerId && partner && !samePerson(run, partner, current.partnerId)) {
		diffs.push({ field: 'partner', before: nameOf(run.persons, current.partnerId), after: partner });
	}
	if (current.discipline && card.discipline && current.discipline !== card.discipline) {
		diffs.push({ field: 'discipline', before: current.discipline, after: card.discipline });
	}
	if (current.role && card.role && current.role !== card.role) {
		diffs.push({ field: 'role', before: current.role, after: card.role });
	}
	return diffs;
}

/** Fills the empty fields, and writes the differences the owner asked for. */
function fill(run: Run, item: Item, current: MatchRow, diffs: CardDiff[], ops: Op[]): void {
	const { card, split } = item;
	const tx = run.tx;
	const patch: Record<string, string | null> = {};
	const empty = (key: keyof MatchRow) => current[key] === null;
	const partner = card.colleagues[0];

	if (empty('matchDate')) patch.matchDate = card.date;
	if (empty('kickoffAt') && card.kickoffAt && (current.matchDate ?? card.date) === card.date) {
		patch.kickoffAt = card.kickoffAt;
	}
	if (empty('discipline') && card.discipline) patch.discipline = card.discipline;
	if (empty('classLabel') && card.competitionText) patch.classLabel = card.competitionText;
	if (empty('round') && split.round) patch.round = split.round;
	if (empty('homeTeamId')) patch.homeTeamId = resolve(run, 'team', card.home, ops);
	if (empty('awayTeamId')) patch.awayTeamId = resolve(run, 'team', card.away, ops);
	if (empty('partnerId') && partner) patch.partnerId = resolve(run, 'person', partner, ops);
	if (empty('venueId') && card.venue) patch.venueId = venueFor(run, card);
	if (empty('competitionId') && split.competition) {
		const label = tx.select().from(season).where(eq(season.id, current.seasonId)).get()!.label;
		patch.competitionId = competitionFor(run, split.competition, current.seasonId, label);
	}

	if (item.row.applied) {
		for (const diff of diffs) {
			switch (diff.field) {
				case 'date':
					patch.matchDate = card.date;
					patch.kickoffAt = card.kickoffAt;
					patch.seasonId = findOrCreateSeason(tx, card.season, run.now);
					break;
				case 'venue':
					patch.venueId = venueFor(run, card);
					break;
				case 'round':
					patch.round = split.round;
					break;
				case 'status':
					patch.status = diff.after;
					break;
				case 'home':
					patch.homeTeamId = resolve(run, 'team', card.home, ops);
					break;
				case 'away':
					patch.awayTeamId = resolve(run, 'team', card.away, ops);
					break;
				case 'partner':
					patch.partnerId = resolve(run, 'person', card.colleagues[0], ops);
					break;
				case 'discipline':
					patch.discipline = card.discipline;
					break;
				case 'role':
					patch.role = card.role;
			}
		}
	}

	const before: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(patch)) {
		if (value === current[key as keyof MatchRow]) delete patch[key];
		else before[key] = current[key as keyof MatchRow];
	}
	if (Object.keys(patch).length === 0) return;
	// The date and the kick-off are checked against each other, so an undo needs both.
	if ('kickoffAt' in patch || 'matchDate' in patch) {
		before.kickoffAt = current.kickoffAt;
		before.matchDate = current.matchDate;
	}
	const written = updateMatch(tx, current.id, patch as MatchPatch, writeOptions(run));
	// A new date or season moves or clears the tournament day; an undo puts it back.
	for (const key of ['tournamentId', 'tournamentDayId'] as const) {
		if (written[key] === current[key]) continue;
		before[key] = current[key];
		patch[key] = written[key];
	}
	ops.push({ op: 'match_filled', matchId: current.id, before, after: patch });
}

/** The match of a card without one of its own: chosen, the same fixture, or null for a new one. */
function findTarget(run: Run, item: Item): MatchRow | null | 'ambiguous' {
	const { card, row, ref } = item;
	const fixtures = fixtureMatches(run, card);
	const preferred = item.preferred && matchById(run.tx, item.preferred);
	if (preferred && !fixtures.some((found) => found.id === preferred.id)) {
		fixtures.push(preferred);
	}
	const excel = fixtures.length === 0 ? excelMatches(run, card) : [];
	row.links = [
		...fixtures.map((found) => describe(run, found, 'fixture')),
		...excel.map((found) => describe(run, found, 'excel'))
	];

	const chosen = run.decisions.links[ref];
	if (chosen) {
		const found = [...fixtures, ...excel].find((candidate) => candidate.id === chosen);
		if (!found) throw new InvalidDecisionError(`Match ${chosen} is not a candidate for ${ref}`);
		row.chosenLink = chosen;
		return found;
	}
	if (run.decisions.fresh?.[ref]) return null;
	if (preferred) return preferred;
	if (fixtures.length === 1) return fixtures[0];
	return fixtures.length > 1 ? 'ambiguous' : null;
}

function processCard(run: Run, item: Item, ops: Op[]): void {
	const { card, row, ref } = item;
	const tx = run.tx;
	const asked = run.decisions.rows?.[ref] === 'apply';

	// A chosen spelling is remembered, also when the match needs nothing else.
	for (const [kind, printed] of [
		['team', card.home],
		['team', card.away],
		['person', card.colleagues[0]]
	] as const) {
		const skipped = !item.identity && heldBack(card) !== null && !asked;
		if (printed && !skipped && run.decisions.names[nameRefId(kind, printed)]) {
			resolve(run, kind, printed, ops);
		}
	}

	let current = item.identity;
	row.target = current ? 'existing' : null;
	if (!current) {
		const held = heldBack(card);
		if (held) {
			row.includable = true;
			if (!asked) {
				row.status = 'skipped';
				row.reason = held;
				return;
			}
			row.applied = true;
		}
		const target = findTarget(run, item);
		if (target === 'ambiguous') {
			row.status = 'skipped';
			row.reason = 'ambiguous';
			return;
		}
		if (target) {
			current = target;
			row.target = 'linked';
		}
	}

	if (!current) {
		const created = createNew(run, item, ops);
		run.claimed.add(created.id);
		row.target = 'new';
		row.matchStatus = created.status as MatchStatus;
		row.matchId = created.id;
		row.status = 'created';
		return;
	}

	run.claimed.add(current.id);
	row.matchId = current.id;
	if (current.deletedAt !== null) {
		if (!hiddenByUndo(tx, current)) {
			row.status = 'skipped';
			row.reason = 'deleted';
			return;
		}
		current = restoreMatch(tx, current.id, writeOptions(run));
		ops.push({ op: 'match_restored', matchId: current.id });
		row.target = 'restored';
	}

	const diffs = differences(run, item, current);
	row.diffs = diffs;
	row.applied = row.applied || (asked && diffs.length > 0);
	fill(run, item, current, diffs, ops);
	const wrote = ops.some((op) => op.op === 'match_filled');
	row.status = row.target === 'restored' ? 'created' : wrote ? 'updated' : 'skipped';
	if (row.status === 'skipped') row.reason = diffs.length > 0 ? 'differences' : 'unchanged';
}

// --- The run -------------------------------------------------------------------------------------

function blankRow(input: RefassistInputRow): RefassistRowOutcome {
	const raw = input.raw;
	const card = raw.kind === 'tournament' ? null : raw;
	return {
		rowId: input.id,
		rowNo: input.rowNo,
		ref: raw.kind === 'match' ? cardRef(raw.matchId) : null,
		status: 'pending',
		reason: null,
		target: null,
		matchId: null,
		date: card?.date ?? null,
		time: raw.kind === 'match' ? raw.time : null,
		home: card?.home ?? null,
		away: card?.away ?? null,
		partner: raw.kind === 'match' ? (raw.colleagues[0] ?? null) : null,
		role: raw.kind === 'match' ? raw.roleText : null,
		competition: null,
		round: null,
		matchStatus: null,
		flags: raw.kind === 'match' ? [...raw.flags] : [],
		diffs: [],
		includable: false,
		applied: false,
		links: [],
		chosenLink: null
	};
}

/** The split of the card's competition text, with the owner's correction; one entry per text. */
function splitOf(run: Run, card: MatchCard): Split {
	if (!card.competitionText) return { ref: '', competition: null, round: null };
	const ref = hash12(`split:${card.season}|${card.competitionText}|${card.tournament ?? ''}`);
	const read = splitCompetition(card.competitionText, card.tournament);
	const name = run.decisions.comp?.[ref] ?? read.competition;
	const correction = run.decisions.round?.[ref];
	const round = correction === undefined ? read.round : correction || null;
	const known = run.outcome.splits.find((entry) => entry.ref === ref);
	if (known) known.cards += 1;
	else {
		run.outcome.splits.push({
			ref,
			text: card.competitionText,
			tournament: card.tournament,
			competition: name,
			round,
			cards: 1
		});
	}
	return { ref, competition: name, round };
}

/** Which match each card already has, and which fixtures with an equal kick-off are spoken for. */
function prepare(run: Run, input: RefassistExecuteInput): Item[] {
	const tx = run.tx;
	const own = new Map(
		tx
			.select()
			.from(match)
			.where(eq(match.source, 'refassist'))
			.all()
			.map((row) => [row.externalId, row])
	);
	const items: Item[] = [];
	for (const inputRow of [...input.rows].sort((a, b) => a.rowNo - b.rowNo)) {
		const raw = inputRow.raw;
		if (raw.kind === 'tournament') {
			const { title, from, to } = raw;
			run.outcome.tournaments.push({ title, from, to });
			continue;
		}
		const row = blankRow(inputRow);
		run.outcome.rows.push(row);
		if (raw.matchId) run.uploaded.add(raw.matchId);
		if (raw.kind === 'failed') {
			row.status = 'failed';
			row.reason = raw.code;
			continue;
		}
		const linked = run.ledger.get(raw.matchId);
		const identity = own.get(raw.matchId) ?? (linked ? matchById(tx, linked) : null);
		if (identity) run.claimed.add(identity.id);
		const split = splitOf(run, raw);
		row.competition = split.competition;
		row.round = split.round;
		items.push({
			input: inputRow,
			card: raw,
			ref: row.ref!,
			row,
			split,
			identity,
			preferred: null
		});
	}
	for (const item of items) {
		const { card } = item;
		if (item.identity || heldBack(card) || !card.kickoffAt) continue;
		if (run.decisions.links[item.ref] || run.decisions.fresh?.[item.ref]) continue;
		const equal = fixtureMatches(run, card).filter((found) => found.kickoffAt === card.kickoffAt);
		if (equal.length !== 1) continue;
		item.preferred = equal[0].id;
		run.claimed.add(equal[0].id);
	}
	return items;
}

/**
 * Scheduled RefAssist matches of a season on the page that the page no longer holds. RefAssist
 * drops a cancelled appointment without a trace, but a partial page would look the same, so nothing
 * happens without the owner's choice.
 */
function missingPass(run: Run, items: Item[], input: RefassistExecuteInput): void {
	const tx = run.tx;
	const seasons = new Set(items.map((item) => item.card.season));
	const idsOf = new Map<string, string[]>();
	for (const [externalId, matchId] of run.ledger) {
		idsOf.set(matchId, [...(idsOf.get(matchId) ?? []), externalId]);
	}
	const scheduled = tx
		.select({ row: match, season: season.label })
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.where(and(eq(match.status, 'scheduled'), isNull(match.deletedAt)))
		.all();
	const journal: Op[] = [];
	for (const { row, season: label } of scheduled) {
		const ids = [...(idsOf.get(row.id) ?? [])];
		if (row.source === 'refassist' && row.externalId) ids.push(row.externalId);
		if (ids.length === 0 || !seasons.has(label)) continue;
		if (run.claimed.has(row.id) || ids.some((id) => run.uploaded.has(id))) continue;
		const ref = hash12(row.id);
		const cancel = !!run.decisions.cancel?.[ref];
		const option = describe(run, row, 'fixture');
		run.outcome.missing.push({
			ref,
			matchId: row.id,
			date: row.matchDate,
			home: option.home,
			away: option.away,
			cancel
		});
		if (!cancel) continue;
		updateMatch(tx, row.id, { status: 'cancelled' }, writeOptions(run));
		journal.push(
			{
				op: 'match_filled',
				matchId: row.id,
				before: { status: 'scheduled' },
				after: { status: 'cancelled' }
			},
			{ op: 'revision_mark', matchId: row.id, revisionNo: latestRevision(tx, row.id) }
		);
	}
	if (journal.length === 0) return;
	// A cancelled match has no card, so no row of its own: its journal goes on the run's first row.
	// An undo reads the journals of all rows together.
	const first = [...input.rows].sort((a, b) => a.rowNo - b.rowNo)[0];
	run.outcome.journals.set(first.id, [...(run.outcome.journals.get(first.id) ?? []), ...journal]);
}

function totalsOf(outcome: RefassistOutcome): RefassistTotals {
	const count = (test: (row: RefassistRowOutcome) => boolean) => outcome.rows.filter(test).length;
	const held = ['reserve', 'unknown_role', 'flagged', 'ambiguous', 'deleted'];
	return {
		cards: outcome.rows.length,
		created: count((row) => row.status === 'created'),
		updated: count((row) => row.status === 'updated'),
		unchanged: count((row) => row.reason === 'unchanged' || row.reason === 'differences'),
		skipped: count((row) => held.includes(row.reason ?? '')),
		failed: count((row) => row.status === 'failed'),
		different: count((row) => row.diffs.length > 0 && !row.applied),
		needsDecision:
			count((row) => row.reason === 'ambiguous') +
			outcome.names.filter((name) => name.candidates.length > 0 && name.action === 'created')
				.length,
		cancelled: outcome.missing.filter((entry) => entry.cancel).length,
		tournaments: outcome.tournaments.length
	};
}

/** Proposes a tournament for every match the run writes and links the ones decided on. */
function linkEvents(run: Run, items: Item[]): void {
	const written = new Map<string, Item>();
	for (const item of items) {
		const { status, matchId } = item.row;
		if (matchId && (status === 'created' || status === 'updated')) written.set(matchId, item);
	}
	const cards = run.outcome.tournaments;
	const inputs: EventInput[] = [...written].map(([matchId, { card, ref }]) => ({
		ref,
		matchId,
		classText: card.competitionText,
		card: card.tournament ? cardFor(cards, card.tournament, card.date) : null
	}));
	const { suggestions, ops } = applyEvents(run.tx, inputs, run.decisions, {
		now: run.now,
		userId: run.userId,
		reason: 'import'
	});
	run.outcome.events = suggestions;
	journalLinks(run.tx, run.outcome.journals, ops, (matchId) => written.get(matchId)!.input.id);
}

/**
 * Runs the import inside `tx`. The caller decides what happens to the transaction: a preview rolls
 * it back, a confirmation commits it and stores the outcome.
 */
export function executeRefassist(
	tx: DbTransaction,
	input: RefassistExecuteInput
): RefassistOutcome {
	const outcome: RefassistOutcome = {
		rows: [],
		splits: [],
		competitions: [],
		missing: [],
		names: [],
		tournaments: [],
		totals: {} as RefassistTotals,
		journals: new Map()
	};
	const run: Run = {
		tx,
		now: input.now,
		userId: input.userId,
		decisions: input.decisions,
		persons: new NameIndex(loadPersonEntries(tx), { initials: true }),
		teams: new NameIndex(loadTeamEntries(tx)),
		names: new Map(),
		nameOps: new Map(),
		claimed: new Set(),
		ledger: loadRefassistLedger(tx),
		uploaded: new Set(),
		outcome
	};
	const items = prepare(run, input);

	for (const item of items) {
		const ops: Op[] = [];
		const namesBefore = new Set(run.names.keys());
		const competitionsBefore = outcome.competitions.length;
		try {
			tx.transaction((savepoint) => processCard({ ...run, tx: savepoint }, item, ops));
		} catch (error) {
			if (error instanceof InvalidDecisionError) throw error;
			// Nothing of this card was written. Forget what it created and report it.
			for (const key of [...run.names.keys()]) if (!namesBefore.has(key)) run.names.delete(key);
			outcome.competitions.length = competitionsBefore;
			run.persons.reset(loadPersonEntries(tx));
			run.teams.reset(loadTeamEntries(tx));
			Object.assign(item.row, {
				status: 'failed',
				reason: 'write_failed',
				matchId: null,
				diffs: [],
				chosenLink: null
			});
			console.error(`Import of card ${item.input.rowNo} failed`, describeError(error));
			continue;
		}
		if (ops.some((op) => op.op !== 'alias_created')) {
			const matchId = item.row.matchId!;
			ops.push({ op: 'revision_mark', matchId, revisionNo: latestRevision(tx, matchId) });
		}
		outcome.journals.set(item.input.id, ops);
	}

	missingPass(run, items, input);
	linkEvents(run, items);

	outcome.names = [...run.names.values()].map((name) => ({
		refId: name.refId,
		kind: name.kind,
		printed: cleanName(name.printed),
		action: name.action,
		displayName: name.displayName,
		candidates: name.candidates,
		choice: name.choice
	}));
	outcome.totals = totalsOf(outcome);
	return outcome;
}
