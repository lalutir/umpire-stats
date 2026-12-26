// The write and match steps of the feedback PDF import, in one function that serves both the
// preview and the confirmation: `executeImport` does everything inside the transaction it is given
// and describes what it did (an Outcome). The preview calls it and rolls the transaction back, so
// what the owner sees is exactly what a confirmation writes, constraint errors included. Nothing
// is ever deleted: the repository functions soft delete, and every change to a match is a revision
// with reason 'import'.
//
// Per match (all forms with the same start time and teams):
//   1. names (teams, partner, coach) resolve to existing records, to a chosen candidate (and the
//      spelling is remembered as an alias), or to a new record;
//   2. the match is found by natural key, linked to an Excel match the owner chose, restored
//      (soft-deleted by an earlier undo) or created; an existing match only gets empty fields
//      filled;
//   3. each form becomes one match_grade (with its original as an attachment), unless the match
//      already has a different grade from that source, which keeps unless the owner says replace.
//      The form's note goes with it; a note changed by hand is only replaced when the owner says so.
// A match is a savepoint: if anything in it fails, none of it is written and its files are
// reported as failed.

import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull, max, or } from 'drizzle-orm';
import { describeError } from '../errors';
import type { GradeSource } from '../../enums';
import { normaliseNote } from '../../match-form';
import { cleanName, nameSimilarity, normalizeName } from '../../names';
import { listNotes } from '../db/match-queries';
import {
	createMatch,
	restoreMatch,
	setGrade,
	setNote,
	updateMatch,
	type GradeRow,
	type MatchRow,
	type WriteOptions
} from '../db/matches';
import { applyEvents, journalLinks, type EventInput } from '../tournaments/apply';
import { splitCompetition } from './competition-split';
import { loadRefassistLedger } from './refassist/ledger';
import type { DbTransaction } from '../db/revisions';
import { attachment, importRun, match, matchGrade, matchRevision, person } from '../db/schema';
import {
	createPerson,
	createPersonAlias,
	createTeam,
	createTeamAlias,
	findOrCreateCompetition,
	findOrCreateSeason,
	findOrCreateVenue,
	loadPersonEntries,
	loadTeamEntries,
	NameIndex,
	type NameKind
} from './entities';
import { normaliseForm, type NormalisedForm } from './pdf/normalise';
import { safeFilename } from './storage';
import {
	InvalidDecisionError,
	type Decisions,
	type ExcelCandidate,
	type FileOutcome,
	type GradeConflict,
	type GroupOutcome,
	type InputRow,
	type NameOutcome,
	type Op,
	type Outcome
} from './types';

interface Prepared {
	row: InputRow;
	n: NormalisedForm;
}

/**
 * What resolving a name needs of a run. The Excel importer passes its own run state with these
 * members, so both importers resolve people the same way (and learn the same aliases).
 */
export interface NameRun {
	tx: DbTransaction;
	now: string;
	decisions: Decisions;
	persons: NameIndex;
	teams: NameIndex;
	names: Map<string, NameOutcome & { index: NameIndex }>;
	/** Operations (alias created) a name resolution still has to journal, by name ref id. */
	nameOps: Map<string, Op[]>;
}

interface Run extends NameRun {
	userId: string | null;
	claimedLinks: Set<string>;
	/** Matches a RefAssist card was linked to (ledger.ts). */
	refassistLinked: Set<string>;
	outcome: Outcome;
}

/** Two grades are the same grade when they agree to this many points (a sheet rounds). */
export const SAME_GRADE = 0.05;
/** An Excel match is offered when its partner matches or at least one grade is the same. */
const MIN_CANDIDATE_SCORE = 2;
const MAX_CANDIDATES = 8;

export function hash12(value: string): string {
	return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

/** Was this match hidden by undoing an import of its own source (not deleted by the owner)? */
export function hiddenByUndo(tx: DbTransaction, row: MatchRow): boolean {
	if (row.deletedAt === null) return false;
	return !!tx
		.select({ id: importRun.id })
		.from(importRun)
		.where(
			and(
				eq(importRun.source, row.source as typeof importRun.$inferSelect.source),
				eq(importRun.status, 'undone'),
				eq(importRun.updatedAt, row.deletedAt)
			)
		)
		.get();
}

/** Id of a name on the preview page: stable for the same kind and spelling. */
export function nameRefId(kind: NameKind, printed: string): string {
	return hash12(`${kind}:${normalizeName(printed)}`);
}

export function groupIdFor(externalId: string): string {
	return hash12(externalId);
}

// --- Names ---------------------------------------------------------------------------------------

export function resolveName(
	run: NameRun,
	kind: NameKind,
	printed: string
): NameOutcome & { index: NameIndex } {
	const refId = nameRefId(kind, printed);
	const cached = run.names.get(refId);
	if (cached) {
		cached.uses += 1;
		return cached;
	}
	const index = kind === 'person' ? run.persons : run.teams;
	const display = cleanName(printed);
	const base = { refId, kind, printed: display, uses: 1, index };

	const exact = index.find(display);
	if (exact) {
		const outcome = {
			...base,
			action: 'existing' as const,
			entityId: exact.id,
			displayName: exact.displayName,
			candidates: [],
			choice: null
		};
		run.names.set(refId, outcome);
		return outcome;
	}

	const candidates = index.candidates(display);
	// A full name whose 'x. surname' is on file is that person unless the owner says otherwise on
	// the preview. Not when another name of this run already took the record.
	const twin = index.initialsTwin(display);
	const suggested =
		candidates.some((candidate) => candidate.id === twin) &&
		![...run.names.values()].some((other) => other.action === 'alias' && other.entityId === twin)
			? twin
			: null;
	const decision = run.decisions.names[refId] ?? suggested;
	let outcome: NameOutcome & { index: NameIndex };
	if (decision && decision !== 'new') {
		const chosen = candidates.find((candidate) => candidate.id === decision);
		if (!chosen) throw new InvalidDecisionError(`Not a candidate for ${kind} ${refId}`);
		outcome = {
			...base,
			action: 'alias',
			entityId: chosen.id,
			displayName: chosen.displayName,
			candidates,
			choice: chosen.id
		};
		const aliasId =
			kind === 'person'
				? createPersonAlias(run.tx, chosen.id, display, run.now)
				: createTeamAlias(run.tx, chosen.id, display, run.now);
		index.addKey(chosen.id, display);
		run.nameOps.set(refId, [
			{ op: 'alias_created', table: kind === 'person' ? 'person_alias' : 'team_alias', id: aliasId }
		]);
	} else {
		const created =
			kind === 'person' ? createPerson(run.tx, display, run.now) : createTeam(run.tx, display, run.now);
		index.add(created);
		outcome = {
			...base,
			action: 'created',
			entityId: created.id,
			displayName: created.displayName,
			candidates,
			choice: candidates.length > 0 ? 'new' : null
		};
	}
	run.names.set(refId, outcome);
	return outcome;
}

/** Operations a name resolution still has to journal (an alias created), handed out once. */
export function takeNameOps(run: Pick<NameRun, 'nameOps'>, name: NameOutcome): Op[] {
	const ops = run.nameOps.get(name.refId) ?? [];
	run.nameOps.delete(name.refId);
	return ops;
}

/**
 * The other umpire of the match: the person in the people block who is not the owner ("Gaat over"
 * names the owner on every form), or else the author of the partner form.
 */
export function pickPartner(group: Prepared[]): string | null {
	const owner = group.map((p) => p.n.subjectName).find((name): name is string => !!name) ?? null;
	const umpires = group
		.map((p) => p.n.umpires.filter((name): name is string => !!name))
		.find((names) => names.length > 0);
	const partnerAuthor =
		group.find((p) => p.n.kind === 'partner')?.n.grade.authorName ?? null;

	if (umpires && umpires.length > 0) {
		const others = owner
			? umpires.filter((name) => nameSimilarity(name, owner) < 0.85)
			: umpires;
		if (others.length === 1) return others[0];
		// Two names and neither is the owner: the partner form's author settles it.
		if (partnerAuthor) {
			const match = umpires.find((name) => nameSimilarity(name, partnerAuthor) >= 0.85);
			if (match) return match;
		}
		return null;
	}
	return partnerAuthor;
}

export function pickCoach(group: Prepared[]): string | null {
	return (
		group.map((p) => p.n.coachName).find((name): name is string => !!name) ??
		group.find((p) => p.n.kind === 'coach')?.n.grade.authorName ??
		null
	);
}

// --- Existing matches ----------------------------------------------------------------------------

function liveGrades(tx: DbTransaction, matchId: string): GradeRow[] {
	return tx
		.select()
		.from(matchGrade)
		.where(and(eq(matchGrade.matchId, matchId), isNull(matchGrade.deletedAt)))
		.all();
}

function findExcelCandidates(
	run: Run,
	seasonId: string,
	partnerId: string | null,
	homeTeamId: string,
	awayTeamId: string,
	forms: Prepared[]
): ExcelCandidate[] {
	const { kickoffAt, matchDate } = forms[0].n.match;
	const rows = run.tx
		.select()
		.from(match)
		.where(
			and(
				eq(match.seasonId, seasonId),
				or(
					and(
						isNull(match.kickoffAt),
						// A match with a date of its own (entered by hand) is only offered for that
						// date: linking fills the kickoff, which would move the match.
						or(isNull(match.matchDate), eq(match.matchDate, matchDate))
					),
					// A hand-entered or RefAssist match linked to an earlier form has that kickoff but
					// keeps its own team spellings, so the natural key can miss it: later forms can
					// join it here.
					and(inArray(match.source, ['manual', 'refassist']), eq(match.kickoffAt, kickoffAt))
				),
				isNull(match.deletedAt)
			)
		)
		.all();
	const candidates: ExcelCandidate[] = [];
	for (const row of rows) {
		if (run.claimedLinks.has(row.id)) continue;
		let score = 0;
		const partnerMatches = partnerId !== null && row.partnerId === partnerId;
		if (partnerMatches) score += 3;
		// A hand-entered or RefAssist match is also the same match by its start, or by its date
		// and teams.
		const sameFixture =
			(row.source === 'manual' || row.source === 'refassist') &&
			(row.kickoffAt === kickoffAt ||
				(row.matchDate === matchDate &&
					row.homeTeamId === homeTeamId &&
					row.awayTeamId === awayTeamId));
		if (sameFixture) score += 3;
		const existing = liveGrades(run.tx, row.id);
		const grades: ExcelCandidate['grades'] = [];
		for (const form of forms) {
			const current = existing.find((grade) => grade.source === form.n.grade.source);
			if (!current) continue;
			const equal = Math.abs(current.score10 - form.n.grade.score10) <= SAME_GRADE;
			if (equal) score += 2;
			grades.push({
				source: form.n.grade.source,
				existing: current.score10,
				incoming: form.n.grade.score10,
				equal
			});
		}
		if (score < MIN_CANDIDATE_SCORE) continue;
		const partnerName = row.partnerId
			? (run.tx.select().from(person).where(eq(person.id, row.partnerId)).get()?.displayName ?? null)
			: null;
		candidates.push({
			matchId: row.id,
			seqInSeason: row.seqInSeason,
			partnerName,
			partnerMatches,
			cards: { green: row.cardsGreen, yellow: row.cardsYellow, red: row.cardsRed },
			grades,
			score
		});
	}
	return candidates
		.sort((a, b) => b.score - a.score || (a.seqInSeason ?? 0) - (b.seqInSeason ?? 0))
		.slice(0, MAX_CANDIDATES);
}

/**
 * The only live match on this date between these teams that RefAssist knows: made by that import,
 * or a match one of its cards was linked to.
 */
function sameDayMatch(
	run: Run,
	matchDate: string,
	homeTeamId: string,
	awayTeamId: string
): MatchRow | null {
	const found = run.tx
		.select()
		.from(match)
		.where(
			and(
				eq(match.matchDate, matchDate),
				eq(match.homeTeamId, homeTeamId),
				eq(match.awayTeamId, awayTeamId),
				isNull(match.deletedAt)
			)
		)
		.all()
		.filter(
			(row) =>
				!run.claimedLinks.has(row.id) && (row.source === 'refassist' || run.refassistLinked.has(row.id))
		);
	return found.length === 1 ? found[0] : null;
}

function sameItems(existingJson: string | null, incoming: Record<string, number>): boolean {
	if (existingJson === null) return true; // a grade typed as a number has no items to compare
	try {
		const existing = JSON.parse(existingJson) as unknown;
		if (Array.isArray(existing)) {
			return JSON.stringify(existing) === JSON.stringify(Object.values(incoming));
		}
		return JSON.stringify(existing) === JSON.stringify(incoming);
	} catch {
		return false;
	}
}

// --- Notes ----------------------------------------------------------------------------------------

/**
 * Writes the note of one form, when that loses nothing: there is no note yet or it is as an import
 * wrote it (and the form's grade is not being refused), or the owner chose to replace the one
 * changed by hand. A form without a note never touches anything. Returns whether it wrote.
 */
function writeNote(
	run: Run,
	matchId: string,
	form: NormalisedForm,
	authorName: string | null,
	gradeKept: boolean,
	outcome: GroupOutcome,
	ops: Op[]
): boolean {
	const source = form.grade.source;
	const incoming = normaliseNote(form.grade.note ?? '');
	if (!incoming) return false;
	const current = listNotes(run.tx, matchId).find((note) => note.source === source);
	if (current && normaliseNote(current.body) === incoming) return false;
	if (current?.editedAt) {
		const ref = hash12(JSON.stringify([outcome.id, source, current.body, incoming]));
		const decision = run.decisions.notes?.[ref] ?? 'keep';
		outcome.noteConflicts.push({ ref, source, existing: current.body, incoming, decision });
		if (decision !== 'replace') return false;
	} else if (gradeKept) return false;

	setNote(
		run.tx,
		matchId,
		{ source, body: incoming, authorName, authoredAt: form.grade.submittedAt, editedAt: null },
		writeOptions(run)
	);
	ops.push({
		op: 'note_written',
		matchId,
		source,
		before: current
			? {
					body: current.body,
					authorName: current.authorName,
					authoredAt: current.authoredAt,
					editedAt: current.editedAt
				}
			: null
	});
	return true;
}

// --- A group of forms: one match ------------------------------------------------------------------

function writeOptions(run: Run): WriteOptions {
	return { now: () => run.now, changedBy: run.userId, reason: 'import' };
}

function mismatchWarnings(group: Prepared[]): string[] {
	const fields = ['classLabel', 'poule', 'venueName', 'hallOrPitch', 'homeScore', 'awayScore'] as const;
	const warnings: string[] = [];
	for (const field of fields) {
		const values = new Set(group.map((p) => String(p.n.match[field] ?? '')));
		if (values.size > 1) warnings.push(`header_mismatch:${field}`);
	}
	return warnings;
}

function processGroup(run: Run, group: Prepared[], outcome: GroupOutcome, lead: Op[]): void {
	const facts = group[0].n.match;
	const tx = run.tx;
	const opts = writeOptions(run);

	// 1. names
	const homeName = resolveName(run, 'team', facts.home);
	const awayName = resolveName(run, 'team', facts.away);
	const partnerPrinted = pickPartner(group);
	const coachPrinted = pickCoach(group);
	const partnerName = partnerPrinted ? resolveName(run, 'person', partnerPrinted) : null;
	const coachName = coachPrinted ? resolveName(run, 'person', coachPrinted) : null;
	if (!partnerPrinted) outcome.warnings.push('partner_unknown');
	for (const name of [homeName, awayName, partnerName, coachName]) {
		if (name) lead.push(...takeNameOps(run, name));
	}

	// 2. reference records
	const seasonId = findOrCreateSeason(tx, facts.seasonLabel, run.now);
	// The class as printed stays on the match; the competition is one per season and a cup round
	// is kept apart (competition-split.ts).
	const split = facts.classLabel ? splitCompetition(facts.classLabel, null) : null;
	const competitionId = split
		? findOrCreateCompetition(tx, split.competition, seasonId, run.now)
		: null;
	const venueId = facts.venueName ? findOrCreateVenue(tx, facts.venueName, facts.city, run.now) : null;
	const partnerId = partnerName?.entityId ?? null;
	const candidatesFor = () =>
		findExcelCandidates(
			run,
			seasonId,
			partnerId,
			homeName.entityId!,
			awayName.entityId!,
			group
		);

	// 3. the match: linked by the owner, found by natural key, restored, or new
	let existing: MatchRow | null = null;
	const linkId = run.decisions.links[outcome.id];
	if (linkId) {
		const candidates = candidatesFor();
		// Candidates are computed against the same state as the preview; one that no longer
		// qualifies (it changed since) cannot be chosen.
		if (!candidates.some((candidate) => candidate.matchId === linkId)) {
			throw new InvalidDecisionError(`Match ${linkId} is not a candidate for group ${outcome.id}`);
		}
		existing = tx.select().from(match).where(eq(match.id, linkId)).get() ?? null;
		run.claimedLinks.add(linkId);
		outcome.target = 'linked';
		outcome.chosenLink = linkId;
	} else {
		existing =
			tx
				.select()
				.from(match)
				.where(
					and(
						eq(match.kickoffAt, facts.kickoffAt),
						eq(match.homeTeamId, homeName.entityId!),
						eq(match.awayTeamId, awayName.entityId!),
						isNull(match.deletedAt)
					)
				)
				.get() ?? null;
		if (existing) {
			outcome.target = 'existing';
		} else {
			// Imported before and undone: the row is soft deleted and its source key is taken.
			const imported =
				tx
					.select()
					.from(match)
					.where(and(eq(match.source, 'refassist_pdf'), eq(match.externalId, facts.externalId)))
					.get() ?? null;
			if (imported) {
				if (imported.deletedAt !== null) {
					existing = restoreMatch(tx, imported.id, opts);
					lead.push({ op: 'match_restored', matchId: imported.id });
					outcome.target = 'restored';
				} else {
					existing = imported;
					outcome.target = 'existing';
				}
			} else {
				// A RefAssist appointment whose kick-off moved afterwards is still this match.
				existing = sameDayMatch(run, facts.matchDate, homeName.entityId!, awayName.entityId!);
				if (existing) outcome.target = 'existing';
				else outcome.candidates = candidatesFor();
			}
		}
	}

	const wanted = {
		kickoffAt: facts.kickoffAt,
		matchDate: facts.matchDate,
		competitionId,
		classLabel: facts.classLabel,
		round: split?.round ?? null,
		poule: facts.poule,
		homeTeamId: homeName.entityId,
		awayTeamId: awayName.entityId,
		venueId,
		hallOrPitch: facts.hallOrPitch,
		discipline: facts.discipline,
		partnerId,
		homeScore: facts.homeScore,
		awayScore: facts.awayScore
	};

	let current: MatchRow;
	if (existing) {
		// Only empty fields are filled (docs/IMPORT.md): what is there stays.
		const patch: Record<string, unknown> = {};
		const before: Record<string, unknown> = {};
		for (const [field, value] of Object.entries(wanted)) {
			const have = (existing as Record<string, unknown>)[field];
			if (value !== null && value !== undefined && (have === null || have === undefined)) {
				patch[field] = value;
				before[field] = null;
			}
		}
		// A feedback form means the game was played: a hand-entered or RefAssist match that was still
		// planned (or cancelled) is completed, and an undo puts its status back.
		if (['manual', 'refassist'].includes(existing.source) && existing.status !== 'played') {
			patch.status = 'played';
			before.status = existing.status;
		}
		if (existing.discipline !== null && facts.discipline && existing.discipline !== facts.discipline) {
			outcome.warnings.push('discipline_differs');
		}
		current = existing;
		if (Object.keys(patch).length > 0) {
			current = updateMatch(tx, existing.id, patch, opts);
			lead.push({ op: 'match_filled', matchId: existing.id, before, after: patch });
		}
	} else {
		current = createMatch(
			tx,
			{
				seasonId,
				scope: 'national',
				discipline: facts.discipline,
				kickoffAt: facts.kickoffAt,
				competitionId,
				classLabel: facts.classLabel,
				round: split?.round ?? null,
				poule: facts.poule,
				homeTeamId: homeName.entityId,
				awayTeamId: awayName.entityId,
				venueId,
				hallOrPitch: facts.hallOrPitch,
				partnerId,
				homeScore: facts.homeScore,
				awayScore: facts.awayScore,
				status: 'played',
				source: 'refassist_pdf',
				externalId: facts.externalId
			},
			opts
		);
		lead.push({ op: 'match_created', matchId: current.id });
		outcome.target = 'new';
	}
	outcome.matchId = current.id;
	outcome.cardsUnknown =
		current.cardsGreen === null || current.cardsYellow === null || current.cardsRed === null;

	// 4. the forms: one grade each
	const handled = new Set<GradeSource>();
	for (const form of group) {
		const file = run.outcome.files.find((entry) => entry.rowId === form.row.id)!;
		const ops: Op[] = run.outcome.journals.get(form.row.id) ?? [];
		run.outcome.journals.set(form.row.id, ops);
		file.matchId = current.id;
		const grade = form.n.grade;

		if (handled.has(grade.source)) {
			file.status = 'skipped';
			file.reason = 'same_source_in_upload';
			continue;
		}
		handled.add(grade.source);

		const present = liveGrades(tx, current.id).find((entry) => entry.source === grade.source);
		const presentAttachment = present?.attachmentId
			? tx.select().from(attachment).where(eq(attachment.id, present.attachmentId)).get()
			: undefined;
		const hasLiveAttachment = !!presentAttachment && presentAttachment.deletedAt === null;
		const same =
			present !== undefined &&
			Math.abs(present.score10 - grade.score10) < 1e-9 &&
			sameItems(present.itemScoresJson, grade.itemScores);

		let action: 'add' | 'link' | 'replace' | 'keep' | 'unchanged';
		if (!present) action = 'add';
		else if (same) action = hasLiveAttachment ? 'unchanged' : 'link';
		else {
			const key = `${outcome.id}:${grade.source}`;
			const decision = run.decisions.grades[key] ?? 'keep';
			const conflict: GradeConflict = {
				source: grade.source,
				existing: present.score10,
				incoming: grade.score10,
				decision
			};
			outcome.conflicts.push(conflict);
			action = decision === 'replace' ? 'replace' : 'keep';
		}

		// The form's author, spelled as the person is known (the partner and the coach).
		let authorName = grade.authorName;
		if (authorName && grade.source === 'partner' && partnerName) authorName = partnerName.displayName;
		if (authorName && grade.source === 'coach' && coachName) authorName = coachName.displayName;
		const noteWritten = writeNote(
			run,
			current.id,
			form.n,
			authorName,
			action === 'keep',
			outcome,
			ops
		);

		if (action === 'unchanged' || action === 'keep') {
			// The grade stays; a note that was written still makes the file an update.
			file.status = noteWritten ? 'updated' : 'skipped';
			file.reason = noteWritten ? null : action === 'keep' ? 'grade_differs_kept' : 'grade_exists';
			continue;
		}

		const stored = form.row.raw.file;
		if (!stored.storedPath) throw new Error(`The original of file ${stored.name} was not stored`);
		const attachmentId = tx
			.insert(attachment)
			.values({
				sha256: stored.sha256,
				filename: safeFilename(stored.name),
				mime: 'application/pdf',
				sizeBytes: stored.size,
				storedPath: stored.storedPath,
				source: 'refassist_pdf',
				createdAt: run.now,
				updatedAt: run.now
			})
			.returning({ id: attachment.id })
			.get().id;
		ops.push({ op: 'attachment_created', attachmentId });

		const saved = setGrade(
			tx,
			current.id,
			{
				source: grade.source,
				score10: grade.score10,
				formVersion: grade.formVersion,
				itemScores: grade.itemScores,
				rawTotal: grade.rawTotal,
				rawMax: grade.rawMax,
				submittedAt: grade.submittedAt,
				authorName,
				attachmentId
			},
			opts
		);
		if (action === 'add') {
			ops.push({ op: 'grade_added', matchId: current.id, gradeId: saved.id, source: grade.source });
			file.status = 'created';
		} else {
			const before = {
				score10: present!.score10,
				formVersion: present!.formVersion,
				itemScoresJson: present!.itemScoresJson,
				rawTotal: present!.rawTotal,
				rawMax: present!.rawMax,
				submittedAt: present!.submittedAt,
				authorName: present!.authorName,
				attachmentId: present!.attachmentId
			};
			ops.push({
				op: action === 'replace' ? 'grade_replaced' : 'grade_linked',
				matchId: current.id,
				gradeId: saved.id,
				source: grade.source,
				before,
				after: { score10: saved.score10, attachmentId }
			});
			file.status = 'updated';
		}
	}
}

/**
 * Runs the import inside `tx`. The caller decides what happens to the transaction: a preview rolls
 * it back, a confirmation commits it and stores the outcome. `rows` are the rows of one run;
 * rows that are not 'pending' (duplicates, failures) are reported as they are.
 */
export function executeImport(
	tx: DbTransaction,
	input: { rows: InputRow[]; decisions: Decisions; now: string; userId: string | null }
): Outcome {
	const outcome: Outcome = {
		files: [],
		groups: [],
		names: [],
		totals: {
			files: 0,
			matchesCreated: 0,
			matchesExisting: 0,
			matchesLinked: 0,
			gradesAdded: 0,
			gradesReplaced: 0,
			gradesLinked: 0,
			skipped: 0,
			duplicates: 0,
			failed: 0
		},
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
		claimedLinks: new Set(),
		refassistLinked: new Set(loadRefassistLedger(tx).values()),
		nameOps: new Map(),
		outcome
	};

	const knownHashes = new Set(
		tx
			.select({ sha256: attachment.sha256 })
			.from(attachment)
			.where(isNull(attachment.deletedAt))
			.all()
			.map((row) => row.sha256)
	);

	// Rows that are not going to be written, and the forms that are.
	const seenHashes = new Set<string>();
	const prepared: Prepared[] = [];
	for (const row of [...input.rows].sort((a, b) => a.rowNo - b.rowNo)) {
		const form = row.raw.parsed;
		const file: FileOutcome = {
			rowId: row.id,
			rowNo: row.rowNo,
			fileName: row.raw.file.name,
			status: row.status,
			reason: row.raw.error?.code ?? null,
			kind: form?.kind ?? null,
			template: form?.template ?? null,
			source: null,
			score10: form?.score10 ?? null,
			groupId: null,
			matchId: null
		};
		outcome.files.push(file);
		if (row.status !== 'pending' || !form) continue;
		if (seenHashes.has(row.raw.file.sha256)) {
			file.status = 'duplicate';
			file.reason = 'same_file_in_upload';
			continue;
		}
		seenHashes.add(row.raw.file.sha256);
		if (knownHashes.has(row.raw.file.sha256)) {
			file.status = 'duplicate';
			file.reason = 'already_imported';
			continue;
		}
		try {
			const n = normaliseForm(form);
			file.source = n.grade.source;
			prepared.push({ row, n });
		} catch {
			file.status = 'failed';
			file.reason = 'invalid_date';
		}
	}

	// Group the forms of one match, in order of kick-off.
	const groups = new Map<string, Prepared[]>();
	for (const item of prepared) {
		const list = groups.get(item.n.match.key) ?? [];
		list.push(item);
		groups.set(item.n.match.key, list);
	}
	const ordered = [...groups.values()].sort(
		(a, b) =>
			a[0].n.match.kickoffAt.localeCompare(b[0].n.match.kickoffAt) ||
			a[0].n.match.key.localeCompare(b[0].n.match.key)
	);

	for (const group of ordered) {
		const facts = group[0].n.match;
		const groupOutcome: GroupOutcome = {
			id: groupIdFor(facts.externalId),
			date: facts.matchDate,
			kickoffAt: facts.kickoffAt,
			home: facts.home,
			away: facts.away,
			classLabel: facts.classLabel,
			...splitOf(facts.classLabel),
			discipline: facts.discipline,
			target: 'new',
			matchId: null,
			candidates: [],
			chosenLink: null,
			conflicts: [],
			noteConflicts: [],
			warnings: [
				...new Set([...group.flatMap((p) => p.n.warnings), ...mismatchWarnings(group)])
			],
			cardsUnknown: true,
			failed: false
		};
		outcome.groups.push(groupOutcome);
		for (const item of group) {
			outcome.files.find((file) => file.rowId === item.row.id)!.groupId = groupOutcome.id;
		}

		const lead: Op[] = [];
		const namesBefore = new Set(run.names.keys());
		try {
			tx.transaction((savepoint) => {
				processGroup({ ...run, tx: savepoint }, group, groupOutcome, lead);
			});
		} catch (error) {
			if (error instanceof InvalidDecisionError) throw error;
			// Nothing of this match was written. Forget the names it created and report its files.
			for (const key of [...run.names.keys()]) if (!namesBefore.has(key)) run.names.delete(key);
			run.persons.reset(loadPersonEntries(tx));
			run.teams.reset(loadTeamEntries(tx));
			groupOutcome.failed = true;
			groupOutcome.matchId = null;
			groupOutcome.target = 'new';
			for (const item of group) {
				const file = outcome.files.find((entry) => entry.rowId === item.row.id)!;
				file.status = 'failed';
				file.reason = 'write_failed';
				file.matchId = null;
				outcome.journals.delete(item.row.id);
			}
			console.error(`Import of match ${groupOutcome.id} failed`, describeError(error));
			continue;
		}
		// The match-level operations go on the first row of the group, so an undo reads them last.
		const leadRow = outcome.journals.get(group[0].row.id) ?? [];
		const wrote =
			lead.length > 0 || group.some((item) => (outcome.journals.get(item.row.id) ?? []).length > 0);
		const mark: Op[] =
			wrote && groupOutcome.matchId
				? [{ op: 'revision_mark', matchId: groupOutcome.matchId, revisionNo: lastRevision(tx, groupOutcome.matchId) }]
				: [];
		outcome.journals.set(group[0].row.id, [...lead, ...leadRow, ...mark]);
	}

	linkEvents(run, groups, outcome);

	outcome.names = [...run.names.values()].map(({ index: _index, ...name }) => {
		void _index;
		return name;
	});
	outcome.totals = totalsOf(outcome);
	return outcome;
}

// --- Tournaments ---------------------------------------------------------------------------------

/**
 * Proposes a tournament for every match the run writes and links the ones decided on. What was
 * linked goes on the journal of the match's first file, with a new revision mark.
 */
function linkEvents(run: Run, groups: Map<string, Prepared[]>, outcome: Outcome): void {
	const written = new Map<string, Prepared[]>();
	const inputs: EventInput[] = [];
	for (const group of groups.values()) {
		const found = outcome.groups.find((entry) => entry.id === groupIdFor(group[0].n.match.externalId));
		if (!found?.matchId || found.failed) continue;
		const writes = group.some((item) => (outcome.journals.get(item.row.id) ?? []).length > 0);
		if (!writes) continue;
		written.set(found.matchId, group);
		inputs.push({
			ref: found.id,
			matchId: found.matchId,
			classText: group[0].n.match.classLabel,
			officials: group.flatMap((item) => item.n.officials)
		});
	}
	const { suggestions, ops } = applyEvents(run.tx, inputs, run.decisions, {
		now: run.now,
		userId: run.userId,
		reason: 'import'
	});
	outcome.events = suggestions;
	journalLinks(run.tx, outcome.journals, ops, (matchId) => written.get(matchId)![0].row.id);
}

function lastRevision(tx: DbTransaction, matchId: string): number {
	return (
		tx
			.select({ latest: max(matchRevision.revisionNo) })
			.from(matchRevision)
			.where(eq(matchRevision.matchId, matchId))
			.get()?.latest ?? 0
	);
}

/** How a class label is split, for the preview. */
function splitOf(classLabel: string | null) {
	const split = classLabel ? splitCompetition(classLabel, null) : null;
	return { competition: split?.competition ?? null, round: split?.round ?? null };
}

function totalsOf(outcome: Outcome): Outcome['totals'] {
	const totals = { ...outcome.totals, files: outcome.files.length };
	for (const group of outcome.groups) {
		if (group.failed) continue;
		if (group.target === 'new' || group.target === 'restored') totals.matchesCreated += 1;
		else if (group.target === 'linked') totals.matchesLinked += 1;
		else totals.matchesExisting += 1;
	}
	for (const file of outcome.files) {
		const ops = outcome.journals.get(file.rowId) ?? [];
		if (ops.some((op) => op.op === 'grade_added')) totals.gradesAdded += 1;
		if (ops.some((op) => op.op === 'grade_replaced')) totals.gradesReplaced += 1;
		if (ops.some((op) => op.op === 'grade_linked')) totals.gradesLinked += 1;
		if (file.status === 'skipped') totals.skipped += 1;
		if (file.status === 'duplicate') totals.duplicates += 1;
		if (file.status === 'failed') totals.failed += 1;
	}
	return totals;
}
