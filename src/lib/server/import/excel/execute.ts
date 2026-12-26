// The write and match steps of the Excel import, in one function that serves both the preview and
// the confirmation, like the PDF importer's executeImport: it does everything inside the transaction
// it is given and describes what it did (an ExcelOutcome). The preview rolls the transaction back,
// so what the owner sees is exactly what a confirmation writes. Nothing is deleted; every change to
// a match is a revision with reason 'import'.
//
// Per sheet row, in a savepoint (a failing row writes nothing and is reported as failed):
//   1. the row finds its match: the match this importer made for the same row before (own), the
//      match the row was linked to in an earlier run (the ledger, see ledger.ts), a match from the
//      feedback PDFs chosen by link.ts, or none (a new match, without date, teams or discipline);
//   2. the partner resolves through the shared name index (aliases, near-duplicates offered);
//   3. plan.ts decides what changes on an existing match (three-way: the sheet now, the sheet at
//      the last import, the database), and this file carries the plan out;
//   4. a row whose partner changed under an existing key (a row inserted above it shifts the
//      positions) is held back unless the owner applies it;
//   5. a row linked to a match that is deleted now is held back: no second match is made for it.
// After the rows: one tournament grade per international competition and season, the original file
// as an attachment (when something was written), and the run-level warnings.

import { and, eq, isNull, inArray, ne } from 'drizzle-orm';
import { describeError } from '../../errors';
import type { GradeSource } from '../../../enums';
import { nameSimilarity } from '../../../names';
import {
	createMatch,
	restoreMatch,
	setGrade,
	updateMatch,
	type GradeRow,
	type MatchRow,
	type WriteOptions
} from '../../db/matches';
import { latestRevision, type DbTransaction } from '../../db/revisions';
import { attachment, competition, match, matchGrade, season } from '../../db/schema';
import {
	CANDIDATE_THRESHOLD,
	createTournamentGrade,
	findOrCreateCompetition,
	findOrCreateSeason,
	findTournamentGrade,
	loadPersonEntries,
	loadTeamEntries,
	NameIndex
} from '../entities';
import {
	hash12,
	hiddenByUndo,
	nameRefId,
	resolveName,
	takeNameOps,
	type NameRun
} from '../execute';
import { safeFilename } from '../storage';
import { InvalidDecisionError, type Decisions, type Op } from '../types';
import { loadLedger, type LedgerEntry } from './ledger';
import {
	isSheetGradeSource,
	SHEET_GRADE_SOURCES,
	type ParsedGrade,
	type SheetGradeSource
} from './grades';
import { planLinks, type LinkableMatch, type LinkableRow, type LinkCandidate, type LinkPlan } from './link';
import { planFields, type FieldMode, type FieldPlan } from './plan';
import { DATA_SHEETS, typeRow } from './sheet';
import { groupTournaments, tournamentKey } from './tournament';
import type { StoredGradeData } from './compare';
import type {
	ExcelInputRow,
	ExcelOutcome,
	ExcelRowOutcome,
	ExcelTotals,
	FieldDiff,
	LinkChoice,
	RawMatchRow,
	RowTarget,
	TournamentOutcome,
	TypedRow
} from './types';

export interface ExcelRunFile {
	sha256: string;
	name: string;
	size: number;
	storedPath: string;
}

export interface ExcelExecuteInput {
	rows: ExcelInputRow[];
	decisions: Decisions;
	now: string;
	userId: string | null;
	/** The uploaded workbook, for the attachment row. Null: no attachment (tests of the executor). */
	file: ExcelRunFile | null;
}

/** More than this share of the known rows of a scope and season changing is worth a warning. */
const MANY_CHANGES_SHARE = 0.1;
/** Fewer known rows than this never warn (a small season changes by a few rows all the time). */
const MANY_CHANGES_MIN_KNOWN = 3;

interface ExcelRun extends NameRun {
	userId: string | null;
	/** Matches linked to a sheet row in this run. */
	claimed: Set<string>;
	ledger: Map<string, LedgerEntry>;
	plans: Map<string, LinkPlan>;
	/** Matches a link candidate can point at, with their live grades. */
	linkable: Map<string, { row: MatchRow; grades: GradeRow[] }>;
	personNames: Map<string, string>;
	teamNames: Map<string, string> | null;
	outcome: ExcelOutcome;
}

interface Item {
	input: ExcelInputRow;
	raw: RawMatchRow;
	typed: TypedRow;
	ref: string;
	row: ExcelRowOutcome;
	own: MatchRow | null;
	/** `own` was hidden by an undo, so the row may link to a match imported since. */
	withdrawn: boolean;
	/** The match of an earlier run that this row was linked to (a PDF match), still live. */
	ledgerTarget: MatchRow | null;
	/** The row was linked to a PDF match that is deleted now: nothing is written for it. */
	targetDeleted: boolean;
	/** The row as it was at the last applied import, typed again. */
	base: TypedRow | undefined;
}

/** The reference of a sheet row in the decisions of a run (row.<ref>, link.<ref>). */
export function rowRef(externalId: string): string {
	return hash12(externalId);
}

function blankRow(input: ExcelInputRow): ExcelRowOutcome {
	const raw = input.raw;
	const isMatch = raw.kind === 'match';
	return {
		rowId: input.id,
		rowNo: input.rowNo,
		sheet: input.sheet ?? raw.sheet,
		scope: raw.scope,
		season: raw.kind === 'match' || raw.kind === 'failed' ? raw.season : null,
		seq: isMatch ? raw.seq : null,
		n: isMatch ? raw.n : null,
		externalId: isMatch ? raw.externalId : null,
		status: 'pending',
		reason: null,
		target: null,
		matchId: null,
		partner: null,
		flags: [],
		diffs: [],
		grades: [],
		needsDecision: null,
		links: [],
		chosenLink: null,
		shifted: null
	};
}

function emptyTotals(): ExcelTotals {
	return {
		rows: 0,
		created: 0,
		updated: 0,
		unchanged: 0,
		failed: 0,
		linked: 0,
		shifted: 0,
		gradesAdded: 0,
		gradesChanged: 0,
		tournamentGrades: 0,
		needsDecision: 0
	};
}

// --- Reading what is there -----------------------------------------------------------------------

function findSeasonId(tx: DbTransaction, label: string): string | null {
	return (
		tx
			.select({ id: season.id })
			.from(season)
			.where(and(eq(season.label, label), isNull(season.deletedAt)))
			.get()?.id ?? null
	);
}

function liveGrades(tx: DbTransaction, matchId: string): GradeRow[] {
	return tx
		.select()
		.from(matchGrade)
		.where(and(eq(matchGrade.matchId, matchId), isNull(matchGrade.deletedAt)))
		.all();
}

function storedOf(grade: GradeRow): StoredGradeData {
	return {
		score10: grade.score10,
		formVersion: grade.formVersion,
		itemScoresJson: grade.itemScoresJson,
		rawTotal: grade.rawTotal,
		rawMax: grade.rawMax
	};
}

function competitionName(tx: DbTransaction, id: string | null): string | null {
	if (!id) return null;
	return (
		tx.select({ name: competition.name }).from(competition).where(eq(competition.id, id)).get()?.name ?? null
	);
}

function loadMatchById(tx: DbTransaction, id: string): MatchRow | null {
	return tx.select().from(match).where(eq(match.id, id)).get() ?? null;
}

/** The persons a name can resolve to without creating anything: spelling, alias or the owner's choice. */
function peekPerson(run: NameRun, printed: string | null): string | null {
	if (!printed) return null;
	const found = run.persons.find(printed);
	if (found) return found.id;
	const decision = run.decisions.names[nameRefId('person', printed)];
	if (decision && decision !== 'new' && run.persons.candidates(printed).some((c) => c.id === decision)) {
		return decision;
	}
	return null;
}

/** Every person the partner name of a row could mean, for finding the match it belongs to. */
function possiblePartners(run: ExcelRun, printed: string | null): string[] {
	if (!printed) return [];
	const found = peekPerson(run, printed);
	return [...new Set([...(found ? [found] : []), ...run.persons.couldBe(printed)])];
}

function teamNameOf(run: ExcelRun, id: string | null): string | null {
	if (!id) return null;
	run.teamNames ??= new Map(loadTeamEntries(run.tx).map((entry) => [entry.id, entry.displayName]));
	return run.teamNames.get(id) ?? null;
}

/** The grades a typed row carries, as source and score. */
function gradeScores(typed: TypedRow): Array<{ source: SheetGradeSource; score10: number }> {
	return SHEET_GRADE_SOURCES.flatMap((source) => {
		const grade = typed.grades[source];
		return grade ? [{ source, score10: grade.score10 }] : [];
	});
}

/** Did these operations write anything to a match (an alias alone is not a change to it)? */
function changedMatch(ops: Op[]): boolean {
	return ops.some((op) => op.op !== 'alias_created');
}

/** Resolves a partner name (an alias or a new person, as the decisions say) and journals what that wrote. */
function resolvePartner(run: ExcelRun, printed: string, ops: Op[]) {
	const name = resolveName(run, 'person', printed);
	ops.push(...takeNameOps(run, name));
	return name;
}

function describeLink(run: ExcelRun, candidate: LinkCandidate): LinkChoice | null {
	const found = run.linkable.get(candidate.matchId);
	if (!found) return null;
	const row = found.row;
	return {
		matchId: row.id,
		tier: candidate.tier,
		date: row.matchDate,
		homeTeam: teamNameOf(run, row.homeTeamId),
		awayTeam: teamNameOf(run, row.awayTeamId),
		classLabel: row.classLabel,
		partnerName: row.partnerId ? (run.personNames.get(row.partnerId) ?? null) : null,
		cards: { green: row.cardsGreen, yellow: row.cardsYellow, red: row.cardsRed },
		grades: candidate.shared
	};
}

// --- Pre-pass: nothing is written ----------------------------------------------------------------

function prepare(run: ExcelRun, input: ExcelExecuteInput): Item[] {
	const tx = run.tx;
	const ownMatches = new Map<string, MatchRow>();
	for (const row of tx.select().from(match).where(eq(match.source, 'excel')).all()) {
		if (row.externalId) ownMatches.set(row.externalId, row);
	}

	const items: Item[] = [];
	const ordered = [...input.rows].sort((a, b) => a.rowNo - b.rowNo);
	for (const inputRow of ordered) {
		const raw = inputRow.raw;
		if (raw.kind === 'header' || raw.kind === 'season' || raw.kind === 'totals') continue;
		const row = blankRow(inputRow);
		run.outcome.rows.push(row);
		if (raw.kind === 'failed') {
			row.status = 'failed';
			row.reason = raw.code;
			continue;
		}
		if (raw.kind !== 'match') continue;
		const typed = typeRow(raw);
		row.partner = typed.partner;
		row.flags = [...typed.flags];
		row.grades = gradeScores(typed);
		const stored = ownMatches.get(raw.externalId) ?? null;
		const entry = run.ledger.get(raw.externalId) ?? null;
		// A match an undo hid no longer holds its row: what was imported since may be the same game.
		const withdrawn = !!stored && hiddenByUndo(tx, stored);
		const foreign = (!stored || withdrawn) && entry ? loadForeign(tx, entry.matchId) : null;
		const own = foreign ? null : stored;
		const ledgerTarget = foreign?.deletedAt === null ? foreign : null;
		const baseRaw = entry?.raw && (own ? entry.matchId === own.id : !!ledgerTarget) ? entry.raw : null;
		items.push({
			input: inputRow,
			raw,
			typed,
			ref: rowRef(raw.externalId),
			row,
			own,
			withdrawn: !!own && withdrawn,
			ledgerTarget,
			targetDeleted: !!foreign && foreign.deletedAt !== null,
			base: baseRaw ? typeRow(baseRaw) : undefined
		});
	}

	planCandidates(run, items);
	return items;
}

/** A match that did not come from the sheet (the target of a linked row), deleted or not, or null. */
function loadForeign(tx: DbTransaction, id: string): MatchRow | null {
	const row = loadMatchById(tx, id);
	return row && row.source !== 'excel' ? row : null;
}

/** The link candidates of every row that has no match yet, in one read-only pass over the rows. */
function planCandidates(run: ExcelRun, items: Item[]): void {
	const tx = run.tx;
	const open = items.filter(
		(item) => (!item.own || item.withdrawn) && !item.ledgerTarget && !item.targetDeleted
	);
	const rows: LinkableRow[] = [];
	const seasonIds = new Set<string>();
	for (const item of open) {
		const seasonId = findSeasonId(tx, item.typed.season);
		const partnerIds = possiblePartners(run, item.typed.partner);
		if (!seasonId || partnerIds.length === 0) continue;
		seasonIds.add(seasonId);
		rows.push({
			ref: item.ref,
			seasonId,
			scope: item.typed.scope,
			partnerIds,
			grades: gradeScores(item.typed)
		});
	}
	if (rows.length === 0) return;

	run.teamNames = new Map(loadTeamEntries(tx).map((entry) => [entry.id, entry.displayName]));
	const claimed = new Set([...run.ledger.values()].map((entry) => entry.matchId));
	const matches = tx
		.select()
		.from(match)
		.where(
			and(
				isNull(match.deletedAt),
				ne(match.source, 'excel'),
				inArray(match.seasonId, [...seasonIds])
			)
		)
		.all();
	const gradesByMatch = new Map<string, GradeRow[]>();
	if (matches.length > 0) {
		for (const grade of tx
			.select()
			.from(matchGrade)
			.where(and(isNull(matchGrade.deletedAt), inArray(matchGrade.matchId, matches.map((m) => m.id))))
			.all()) {
			const list = gradesByMatch.get(grade.matchId) ?? [];
			list.push(grade);
			gradesByMatch.set(grade.matchId, list);
		}
	}
	const linkable: LinkableMatch[] = matches.map((row) => {
		const grades = gradesByMatch.get(row.id) ?? [];
		run.linkable.set(row.id, { row, grades });
		return {
			id: row.id,
			seasonId: row.seasonId,
			scope: row.scope as LinkableMatch['scope'],
			partnerId: row.partnerId,
			claimed: claimed.has(row.id),
			grades: grades.map((grade) => ({ source: grade.source as GradeSource, score10: grade.score10 }))
		};
	});
	for (const [ref, plan] of planLinks(rows, linkable)) run.plans.set(ref, plan);
}

// --- Writing one row -----------------------------------------------------------------------------

function writeOptions(run: ExcelRun): WriteOptions {
	return { now: () => run.now, changedBy: run.userId, reason: 'import' };
}

/** The link the row takes: the owner's choice, or the unique agreeing match; null for a new match. */
function chooseLink(run: ExcelRun, item: Item): string | null {
	const plan = run.plans.get(item.ref);
	const decided = run.decisions.links[item.ref];
	if (decided) {
		if (!plan?.candidates.some((candidate) => candidate.matchId === decided)) {
			throw new InvalidDecisionError(`Match ${decided} is not a candidate for row ${item.ref}`);
		}
		if (run.claimed.has(decided)) {
			throw new InvalidDecisionError(`Match ${decided} is chosen for two rows`);
		}
		return decided;
	}
	if (run.decisions.rows?.[item.ref] === 'new') return null;
	const proposed = plan?.default ?? null;
	return proposed && !run.claimed.has(proposed) ? proposed : null;
}

function haveOf(run: ExcelRun, current: MatchRow) {
	return {
		cardsGreen: current.cardsGreen,
		cardsYellow: current.cardsYellow,
		cardsRed: current.cardsRed,
		legacyOverallGrade: current.legacyOverallGrade,
		homeCountry: current.homeCountry,
		awayCountry: current.awayCountry,
		category: current.category,
		competitionName: competitionName(run.tx, current.competitionId)
	};
}

function gradeInputOf(source: SheetGradeSource, grade: ParsedGrade) {
	return {
		source,
		score10: grade.score10,
		formVersion: grade.formVersion,
		itemScores: grade.itemScores,
		rawTotal: grade.rawTotal,
		rawMax: grade.rawMax
	};
}

function createNew(run: ExcelRun, item: Item, ops: Op[]): MatchRow {
	const { typed } = item;
	const tx = run.tx;
	const partnerName = typed.partner ? resolvePartner(run, typed.partner, ops) : null;
	const seasonId = findOrCreateSeason(tx, typed.season, run.now);
	const competitionId = typed.international?.competition
		? findOrCreateCompetition(tx, typed.international.competition, seasonId, run.now, 'international')
		: null;
	const created = createMatch(
		tx,
		{
			seasonId,
			scope: typed.scope,
			seqInSeason: typed.seq,
			competitionId,
			category: typed.international?.category ?? null,
			homeCountry: typed.international?.homeCountry ?? null,
			awayCountry: typed.international?.awayCountry ?? null,
			partnerId: partnerName?.entityId ?? null,
			cardsGreen: typed.cards.green,
			cardsYellow: typed.cards.yellow,
			cardsRed: typed.cards.red,
			legacyOverallGrade: typed.legacy,
			status: 'played',
			source: 'excel',
			externalId: typed.externalId
		},
		writeOptions(run)
	);
	ops.push({ op: 'match_created', matchId: created.id });
	for (const source of SHEET_GRADE_SOURCES) {
		const grade = typed.grades[source];
		if (!grade) continue;
		const saved = setGrade(tx, created.id, gradeInputOf(source, grade), writeOptions(run));
		ops.push({ op: 'grade_added', matchId: created.id, gradeId: saved.id, source });
	}
	return created;
}

/** Carries out a plan on an existing match, and journals it. */
function applyPlan(run: ExcelRun, current: MatchRow, plan: FieldPlan, partner: { set: string | null }, ops: Op[]) {
	const tx = run.tx;
	const patch: Record<string, number | string | null> = { ...plan.patch };
	const before: Record<string, number | string | null> = { ...plan.before };
	if (plan.competition) {
		patch.competitionId = findOrCreateCompetition(
			tx,
			plan.competition,
			current.seasonId,
			run.now,
			'international'
		);
		before.competitionId = current.competitionId;
	}
	if (partner.set) {
		patch.partnerId = partner.set;
		before.partnerId = current.partnerId;
	}
	if (Object.keys(patch).length > 0) {
		updateMatch(tx, current.id, patch, writeOptions(run));
		ops.push({ op: 'match_filled', matchId: current.id, before, after: patch });
	}
	const live = new Map(liveGrades(tx, current.id).map((grade) => [grade.source, grade]));
	for (const gradePlan of plan.gradePlans) {
		const existing = live.get(gradePlan.source);
		const saved = setGrade(tx, current.id, gradeInputOf(gradePlan.source, gradePlan.grade), writeOptions(run));
		if (!existing) {
			ops.push({ op: 'grade_added', matchId: current.id, gradeId: saved.id, source: gradePlan.source });
		} else {
			ops.push({
				op: 'grade_replaced',
				matchId: current.id,
				gradeId: saved.id,
				source: gradePlan.source,
				before: {
					score10: existing.score10,
					formVersion: existing.formVersion,
					itemScoresJson: existing.itemScoresJson,
					rawTotal: existing.rawTotal,
					rawMax: existing.rawMax,
					submittedAt: existing.submittedAt,
					authorName: existing.authorName,
					attachmentId: existing.attachmentId
				},
				after: { score10: saved.score10, attachmentId: saved.attachmentId }
			});
		}
	}
}

/**
 * A row with no match of its own: the match from the feedback PDFs it links to, or null for a new
 * match. The candidates, the chosen link and a link decision still open are recorded on the row.
 */
function findLinkTarget(run: ExcelRun, item: Item): MatchRow | null {
	const { row } = item;
	const linkId = chooseLink(run, item);
	const plan = run.plans.get(item.ref);
	row.links = (plan?.candidates ?? [])
		.map((candidate) => describeLink(run, candidate))
		.filter((choice): choice is LinkChoice => choice !== null);
	if (!linkId) {
		if (plan?.reason === 'ambiguous' || plan?.reason === 'contested') row.needsDecision = 'link';
		return null;
	}
	run.claimed.add(linkId);
	row.chosenLink = linkId;
	return loadMatchById(run.tx, linkId)!;
}

type RowResult = 'written' | 'held';

function processRow(run: ExcelRun, item: Item, ops: Op[]): RowResult {
	const { typed, row } = item;
	const tx = run.tx;
	let current: MatchRow | null;
	let target: RowTarget;

	if (item.targetDeleted) {
		// The owner removed the match this row belongs to. A new one would be a duplicate of it.
		row.status = 'skipped';
		row.reason = 'linked_deleted';
		row.flags.push('linked_deleted');
		return 'held';
	}

	if (item.own && !item.withdrawn) {
		target = item.own.deletedAt === null ? 'own' : 'restored';
		current = item.own;
	} else if (item.ledgerTarget) {
		target = 'linked';
		current = item.ledgerTarget;
	} else {
		current = findLinkTarget(run, item);
		target = current ? 'linked' : item.own ? 'restored' : 'new';
		current ??= item.own;
	}
	row.target = target;

	if (target === 'new' || !current) {
		const created = createNew(run, item, ops);
		row.matchId = created.id;
		row.status = 'created';
		return 'written';
	}

	// An existing match. Restore first when the owner (or an undo) had hidden it.
	if (target === 'restored') {
		current = restoreMatch(tx, current.id, writeOptions(run));
		ops.push({ op: 'match_restored', matchId: current.id });
	}
	row.matchId = current.id;

	const apply = run.decisions.rows?.[item.ref] === 'apply';
	const mode: FieldMode = {
		force: target === 'restored' || (target === 'own' && apply),
		fillOnly: target === 'linked'
	};

	// Partner: a different partner under an existing key is a shifted row.
	let partnerSet: string | null = null;
	let partnerDiff: FieldDiff | null = null;
	if (typed.partner) {
		const peeked = peekPerson(run, typed.partner);
		const haveName = current.partnerId ? (run.personNames.get(current.partnerId) ?? null) : null;
		if (current.partnerId === null || target === 'restored') {
			if (peeked !== current.partnerId) {
				const name = resolvePartner(run, typed.partner, ops);
				partnerSet = name.entityId;
				partnerDiff = { field: 'partner', before: haveName, after: name.displayName };
			}
		} else if (
			peeked !== current.partnerId &&
			// A linked match may spell the same colleague differently ('x. surname').
			!(target === 'linked' && run.persons.mayName(current.partnerId, typed.partner))
		) {
			const isOwn = target === 'own';
			// A linked match keeps its partner, whatever is decided; say so.
			if (!isOwn) row.flags.push('kept_differs:partner');
			// A row under a key that had a match before (its own, or the one it was linked to) that now
			// names another partner is a shifted row, whichever kind of match it was.
			if (isOwn || item.ledgerTarget) {
				row.shifted = { existingPartner: haveName, sheetPartner: typed.partner };
				if (isOwn) partnerDiff = { field: 'partner', before: haveName, after: typed.partner };
				if (!apply) {
					// Held back: what applying would change is shown, nothing is written.
					const plan = planFor(
						run,
						item,
						current,
						isOwn ? { force: true, fillOnly: false } : mode
					);
					row.status = 'skipped';
					row.reason = 'shifted_kept';
					row.needsDecision = 'shifted';
					row.matchId = null;
					row.diffs = partnerDiff ? [partnerDiff, ...plan.diffs] : plan.diffs;
					row.flags.push(...plan.flags);
					return 'held';
				}
				if (isOwn) partnerSet = resolvePartner(run, typed.partner, ops).entityId;
			}
		}
	}

	if (!typed.partner && current.partnerId && item.base?.partner) row.flags.push('kept_blank:partner');
	const plan = planFor(run, item, current, mode);
	applyPlan(run, current, plan, { set: partnerSet }, ops);
	row.diffs = partnerDiff && partnerSet ? [partnerDiff, ...plan.diffs] : plan.diffs;
	row.flags.push(...plan.flags);

	if (target === 'restored') row.status = 'created';
	else row.status = changedMatch(ops) ? 'updated' : 'skipped';
	if (row.status === 'skipped') row.reason = 'unchanged';
	return 'written';
}

/** What a field plan compares the sheet row with: the match as it is now, and the sheet at the last import. */
function planFor(run: ExcelRun, item: Item, current: MatchRow, mode: FieldMode): FieldPlan {
	return planFields({
		typed: item.typed,
		base: item.base,
		have: haveOf(run, current),
		grades: gradesBySource(liveGrades(run.tx, current.id)),
		mode
	});
}

function gradesBySource(grades: GradeRow[]): Partial<Record<SheetGradeSource, StoredGradeData>> {
	const result: Partial<Record<SheetGradeSource, StoredGradeData>> = {};
	for (const grade of grades) {
		if (isSheetGradeSource(grade.source)) result[grade.source] = storedOf(grade);
	}
	return result;
}

// --- After the rows ------------------------------------------------------------------------------

function tournamentPass(run: ExcelRun, items: Item[]): void {
	const international = items.filter((item) => item.typed.international && item.row.status !== 'failed');
	const groups = groupTournaments(
		international.map((item) => ({
			season: item.typed.season,
			competition: item.typed.international!.competition,
			legacy: item.typed.legacy,
			legacyTyped: item.typed.legacyTyped
		}))
	);
	const firstRow = new Map<string, Item>();
	for (const item of international) {
		const name = item.typed.international!.competition;
		if (!name) continue;
		const key = tournamentKey(item.typed.season, name);
		if (!firstRow.has(key)) firstRow.set(key, item);
	}

	for (const group of groups) {
		if (group.status === 'none') continue;
		const report: TournamentOutcome = {
			competition: group.competition,
			season: group.season,
			status: group.status === 'mixed' ? 'mixed' : 'unchanged',
			score10: group.score10,
			existing: null,
			rows: group.rows
		};
		run.outcome.tournaments.push(report);
		if (group.status !== 'grade' || group.score10 === null) continue;
		const carrier = firstRow.get(group.key);
		try {
			run.tx.transaction((savepoint) => {
				const seasonId = findOrCreateSeason(savepoint, group.season, run.now);
				const competitionId = findOrCreateCompetition(
					savepoint,
					group.competition,
					seasonId,
					run.now,
					'international'
				);
				const existing = findTournamentGrade(savepoint, competitionId, seasonId);
				if (!existing) {
					const id = createTournamentGrade(
						savepoint,
						{ competitionId, seasonId, score10: group.score10! },
						run.now
					);
					report.status = 'created';
					if (carrier) journalOf(run, carrier.input.id).push({ op: 'tournament_grade_added', id });
				} else if (Math.abs(existing.score10 - group.score10!) < 1e-9) {
					report.status = 'unchanged';
					report.existing = existing.score10;
				} else {
					report.status = 'differs';
					report.existing = existing.score10;
				}
			});
		} catch (error) {
			console.error(`Tournament grade of ${group.season} failed`, describeError(error));
			report.status = 'none';
			run.outcome.warnings.push(`tournament_failed:${group.competition}:${group.season}`);
		}
	}
}

function journalOf(run: ExcelRun, rowId: string): Op[] {
	let ops = run.outcome.journals.get(rowId);
	if (!ops) {
		ops = [];
		run.outcome.journals.set(rowId, ops);
	}
	return ops;
}

/** The original workbook as an attachment, once: an earlier run that stored the same bytes is reused. */
function attachOriginal(run: ExcelRun, file: ExcelRunFile, items: Item[]): void {
	const live = run.tx
		.select({ id: attachment.id })
		.from(attachment)
		.where(and(eq(attachment.sha256, file.sha256), isNull(attachment.deletedAt)))
		.get();
	if (live) return;
	const id = run.tx
		.insert(attachment)
		.values({
			sha256: file.sha256,
			filename: safeFilename(file.name, 'bestand.xlsx'),
			mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			sizeBytes: file.size,
			storedPath: file.storedPath,
			source: 'excel',
			createdAt: run.now,
			updatedAt: run.now
		})
		.returning({ id: attachment.id })
		.get().id;
	// On the first row that wrote something, so an undo reads it last.
	const carrier =
		items.find((item) => (run.outcome.journals.get(item.input.id) ?? []).length > 0) ?? items[0];
	if (carrier) journalOf(run, carrier.input.id).unshift({ op: 'attachment_created', attachmentId: id });
}

function warnManyChanges(run: ExcelRun, items: Item[]): void {
	const known = new Map<string, { known: number; changed: number }>();
	for (const item of items) {
		// A row whose earlier import was undone starts afresh: nothing of it is being changed.
		if ((!item.own || item.withdrawn) && !item.ledgerTarget) continue;
		const key = `${item.typed.scope}:${item.typed.season}`;
		const entry = known.get(key) ?? { known: 0, changed: 0 };
		entry.known += 1;
		if (item.row.status === 'updated' || item.row.reason === 'shifted_kept') entry.changed += 1;
		known.set(key, entry);
	}
	for (const [key, { known: total, changed }] of known) {
		if (total > MANY_CHANGES_MIN_KNOWN && changed / total > MANY_CHANGES_SHARE) {
			run.outcome.warnings.push(`many_changes:${key}:${changed}:${total}`);
		}
	}
}

/** A data sheet the file does not have is skipped; a misspelled sheet name must not go unnoticed. */
function warnAbsentSheets(run: ExcelRun, rows: ExcelInputRow[]): void {
	for (const { name, scope } of DATA_SHEETS) {
		// Every sheet that was read left at least its header row.
		if (!rows.some((row) => row.raw.scope === scope)) {
			run.outcome.warnings.push(`sheet_absent:${name}`);
		}
	}
}

/** Two names this file adds as new people that look like one: probably a typo. */
function warnSimilarNames(run: ExcelRun): void {
	const created = [...run.names.values()].filter((name) => name.action === 'created');
	for (let i = 0; i < created.length; i += 1) {
		for (let j = i + 1; j < created.length; j += 1) {
			if (nameSimilarity(created[i].printed, created[j].printed) >= CANDIDATE_THRESHOLD) {
				run.outcome.warnings.push(`similar_names:${created[i].printed}|${created[j].printed}`);
			}
		}
	}
}

function totalsOf(outcome: ExcelOutcome): ExcelTotals {
	const totals = emptyTotals();
	totals.rows = outcome.rows.length;
	for (const row of outcome.rows) {
		if (row.status === 'created') totals.created += 1;
		else if (row.status === 'updated') totals.updated += 1;
		else if (row.status === 'failed') totals.failed += 1;
		else if (row.reason === 'shifted_kept') totals.shifted += 1;
		else totals.unchanged += 1;
		if (row.target === 'linked') totals.linked += 1;
		if (row.needsDecision) totals.needsDecision += 1;
		const ops = outcome.journals.get(row.rowId) ?? [];
		totals.gradesAdded += ops.filter((op) => op.op === 'grade_added').length;
		totals.gradesChanged += ops.filter((op) => op.op === 'grade_replaced').length;
	}
	totals.tournamentGrades = outcome.tournaments.filter((t) => t.status === 'created').length;
	totals.needsDecision += outcome.names.filter((name) => name.candidates.length > 0 && name.action === 'created').length;
	return totals;
}

function startRun(tx: DbTransaction, input: ExcelExecuteInput, outcome: ExcelOutcome): ExcelRun {
	const personEntries = loadPersonEntries(tx);
	return {
		tx,
		now: input.now,
		userId: input.userId,
		decisions: input.decisions,
		persons: new NameIndex(personEntries, { initials: true }),
		teams: new NameIndex([]),
		names: new Map(),
		nameOps: new Map(),
		claimed: new Set(),
		ledger: loadLedger(tx),
		plans: new Map(),
		linkable: new Map(),
		personNames: new Map(personEntries.map((entry) => [entry.id, entry.displayName])),
		teamNames: null,
		outcome
	};
}

/**
 * Runs the import inside `tx`. The caller decides what happens to the transaction: a preview rolls
 * it back, a confirmation commits it and stores the outcome. Rows that are not match rows (the
 * header, season rows, the Totaal sheets) are not part of the outcome.
 */
export function executeExcelImport(tx: DbTransaction, input: ExcelExecuteInput): ExcelOutcome {
	const outcome: ExcelOutcome = {
		rows: [],
		names: [],
		tournaments: [],
		warnings: [],
		totals: emptyTotals(),
		journals: new Map()
	};
	const run = startRun(tx, input, outcome);

	const items = prepare(run, input);

	for (const item of items) {
		const ops: Op[] = [];
		const namesBefore = new Set(run.names.keys());
		let result: RowResult;
		try {
			result = tx.transaction((savepoint) => processRow({ ...run, tx: savepoint }, item, ops));
		} catch (error) {
			if (error instanceof InvalidDecisionError) throw error;
			// Nothing of this row was written. Forget the names it created and report it.
			for (const key of [...run.names.keys()]) if (!namesBefore.has(key)) run.names.delete(key);
			run.persons.reset(loadPersonEntries(tx));
			if (item.row.chosenLink) run.claimed.delete(item.row.chosenLink);
			Object.assign(item.row, {
				status: 'failed',
				reason: 'write_failed',
				matchId: null,
				diffs: [],
				chosenLink: null
			});
			console.error(`Import of sheet row ${item.input.rowNo} failed`, describeError(error));
			continue;
		}
		if (result === 'written') {
			const matchId = item.row.matchId;
			if (matchId && changedMatch(ops)) {
				ops.push({ op: 'revision_mark', matchId, revisionNo: latestRevision(tx, matchId) });
			}
		}
		outcome.journals.set(item.input.id, ops);
	}

	tournamentPass(run, items);

	const wrote =
		outcome.rows.some((row) => row.status === 'created' || row.status === 'updated') ||
		outcome.tournaments.some((t) => t.status === 'created');
	if (wrote && input.file) attachOriginal(run, input.file, items);

	warnAbsentSheets(run, input.rows);
	warnManyChanges(run, items);
	warnSimilarNames(run);
	outcome.names = [...run.names.values()].map((name) => ({
		refId: name.refId,
		printed: name.printed,
		action: name.action,
		displayName: name.displayName,
		candidates: name.candidates,
		choice: name.choice,
		uses: name.uses
	}));
	outcome.totals = totalsOf(outcome);
	return outcome;
}
