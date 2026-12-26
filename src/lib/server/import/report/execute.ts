// The run of a tournament report, used for the preview (rolled back) and the confirmation alike:
//   1. each U1 or U2 assignment is linked to one international match that already exists, and fills
//      in only what that match does not have yet: date, start time (when the event was in the
//      Netherlands), score and, for a match on a tournament, its day. No match is ever created;
//   2. the written feedback becomes the umpire coach's note of every international match of the same
//      competition and season, unless a match already has another note there, which stays unless the
//      owner says replace;
//   3. the overall mark of the report is never stored: the tournament grade is left as it is.

import { createHash } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { ImportRowStatus } from '../../../enums';
import { normaliseNote } from '../../../match-form';
import { amsterdamLocalToInstant, seasonLabelForDate } from '../../../time';
import { listNotes } from '../../db/match-queries';
import { setNote, updateMatch, type MatchRow, type WriteOptions } from '../../db/matches';
import { latestRevision, type DbTransaction } from '../../db/revisions';
import { attachment, competition, importRow, importRun, match, season } from '../../db/schema';
import { ensureDay } from '../../db/tournament-link';
import { findTournamentGrade } from '../entities';
import { InvalidDecisionError, type Decisions, type Op } from '../types';
import { scoreOf, sidesSwapped, suggestMatch } from './link';
import type {
	Assignment,
	AssignmentOutcome,
	MatchChoice,
	NoteOutcome,
	RawReportRow,
	ReportInputRow,
	ReportOutcome
} from './types';

export interface ReportRun {
	rows: ReportInputRow[];
	decisions: Decisions;
	now: string;
	userId: string | null;
}

/** The roles that are the owner's own matches; a reserve ('RU') did not umpire. */
const IMPORTED_ROLES = new Set(['U1', 'U2']);

type ReportRow = Extract<RawReportRow, { kind: 'report' }>;
type Choice = MatchChoice & { row: MatchRow };

/** What the outcome carries of a match: the row itself stays here. */
function shown({ row, ...choice }: Choice): MatchChoice {
	void row;
	return choice;
}

const hash12 = (text: string): string =>
	createHash('sha256').update(text).digest('hex').slice(0, 12);

/** The same assignment on every download of the report. */
export function assignmentKey(event: string, one: Assignment): string {
	return createHash('sha256')
		.update(JSON.stringify([event, one.date, one.time, one.home, one.away]))
		.digest('hex');
}

function loadMatches(tx: DbTransaction): Choice[] {
	return tx
		.select({ row: match, season: season.label, competition: competition.name })
		.from(match)
		.innerJoin(season, eq(season.id, match.seasonId))
		.leftJoin(competition, eq(competition.id, match.competitionId))
		.where(and(eq(match.scope, 'international'), isNull(match.deletedAt)))
		.orderBy(asc(match.seqInSeason), asc(match.createdAt), asc(match.id))
		.all()
		.map((found) => ({
			row: found.row,
			matchId: found.row.id,
			homeCountry: found.row.homeCountry,
			awayCountry: found.row.awayCountry,
			category: found.row.category,
			competition: found.competition,
			season: found.season,
			date: found.row.matchDate
		}));
}

/** Which match earlier, not undone, report runs gave an assignment (the newest wins). */
function loadLinks(tx: DbTransaction): Map<string, string> {
	const rows = tx
		.select({ key: importRow.sourceKey, matchId: importRow.matchId })
		.from(importRow)
		.innerJoin(importRun, eq(importRun.id, importRow.runId))
		.where(and(eq(importRun.format, 'tournament_report'), eq(importRun.status, 'applied')))
		.orderBy(asc(importRun.startedAt), asc(importRun.id))
		.all();
	return new Map(rows.flatMap((row) => (row.key && row.matchId ? [[row.key, row.matchId]] : [])));
}

/**
 * The matches an assignment can be linked to: those of the two countries, or, when the names fit no
 * match, every one that could still be it. Seasons run to 31 July, so an event that ends in August
 * lies in two of them: the season of its first day counts as well.
 */
function choicesFor(one: Assignment, matches: Choice[], eventSeason: string): Choice[] {
	const seasons = new Set([eventSeason, seasonLabelForDate(one.date)]);
	const inSeason = matches.filter((choice) => seasons.has(choice.season));
	const ofTeams = inSeason.filter((choice) => sidesSwapped(one, choice) !== null);
	return ofTeams.length > 0
		? ofTeams
		: inSeason.filter((choice) => choice.date === null || choice.date === one.date);
}

/** Fills the empty fields of the linked match. Returns what was written. */
function fillMatch(
	tx: DbTransaction,
	choice: Choice,
	one: Assignment,
	inNetherlands: boolean,
	options: WriteOptions & { now: () => string },
	ops: Op[]
): AssignmentOutcome['fills'] {
	const current = choice.row;
	const patch: Record<string, unknown> = {};
	const fills: AssignmentOutcome['fills'] = { date: null, time: null, score: null };

	if (current.matchDate === null) {
		patch.matchDate = one.date;
		fills.date = one.date;
	}
	if (current.kickoffAt === null && inNetherlands) {
		const [year, month, day] = one.date.split('-').map(Number);
		const [hour, minute] = one.time.split(':').map(Number);
		patch.kickoffAt = amsterdamLocalToInstant({ year, month, day, hour, minute });
		fills.time = one.time;
	}
	const score = scoreOf(one.result);
	const swapped = sidesSwapped(one, choice);
	if (score && swapped !== null && current.homeScore === null && current.awayScore === null) {
		const [home, away] = swapped ? [score[1], score[0]] : score;
		patch.homeScore = home;
		patch.awayScore = away;
		fills.score = `${home} - ${away}`;
	}
	if (current.tournamentId && !current.tournamentDayId) {
		const day = ensureDay(tx, current.tournamentId, one.date, options.now());
		if (day.created) {
			ops.push({ op: 'day_created', id: day.id, tournamentId: current.tournamentId });
		}
		patch.tournamentDayId = day.id;
	}

	if (Object.keys(patch).length === 0) return fills;
	const before = Object.fromEntries(
		Object.keys(patch).map((key) => [key, (current as Record<string, unknown>)[key]])
	);
	choice.row = updateMatch(tx, current.id, patch, options);
	choice.date = choice.row.matchDate;
	ops.push({ op: 'match_filled', matchId: current.id, before, after: patch });
	return fills;
}

/** The note on one match of the tournament. */
function writeNote(
	tx: DbTransaction,
	run: ReportRun,
	target: Choice,
	body: string,
	author: string | null,
	options: WriteOptions,
	ops: Op[]
): NoteOutcome {
	const current = listNotes(tx, target.matchId).find((note) => note.source === 'coach');
	const existing = current ? current.body : null;
	const ref = hash12(JSON.stringify([target.matchId, existing, body]));
	const outcome = (status: NoteOutcome['status']): NoteOutcome => ({
		ref,
		match: shown(target),
		status,
		existing
	});
	if (current && normaliseNote(current.body) === body) return outcome('unchanged');
	if (current && run.decisions.notes?.[ref] !== 'replace') return outcome('kept');

	setNote(
		tx,
		target.matchId,
		{ source: 'coach', body, authorName: author, authoredAt: null, editedAt: null },
		options
	);
	ops.push({
		op: 'note_written',
		matchId: target.matchId,
		source: 'coach',
		before: current
			? {
					body: current.body,
					authorName: current.authorName,
					authoredAt: current.authoredAt,
					editedAt: current.editedAt
				}
			: null
	});
	return outcome(current ? 'replaced' : 'added');
}

/** The uploaded file is kept as an original, once. */
function keepOriginal(tx: DbTransaction, head: ReportRow, now: string): Op[] {
	const { file } = head;
	const stored = tx
		.select({ id: attachment.id })
		.from(attachment)
		.where(and(eq(attachment.sha256, file.sha256), isNull(attachment.deletedAt)))
		.get();
	if (stored) return [];
	const { id } = tx
		.insert(attachment)
		.values({
			sha256: file.sha256,
			filename: file.name,
			mime: 'application/pdf',
			sizeBytes: file.size,
			storedPath: file.storedPath,
			source: 'other',
			createdAt: now,
			updatedAt: now
		})
		.returning({ id: attachment.id })
		.get();
	return [{ op: 'attachment_created', attachmentId: id }];
}

export function executeReport(tx: DbTransaction, run: ReportRun): ReportOutcome {
	const headRow = run.rows.find((row) => row.raw.kind === 'report');
	if (!headRow || headRow.raw.kind !== 'report') throw new Error('The run has no report row');
	const head = headRow.raw;
	const options = { now: () => run.now, changedBy: run.userId, reason: 'import' as const };
	const inNetherlands = /\bNED\b/.test(head.report.location ?? '');

	const items = run.rows.flatMap((row) =>
		row.raw.kind === 'assignment' ? [{ row, one: row.raw.assignment }] : []
	);
	const eventSeason = seasonLabelForDate(items.map((item) => item.one.date).sort()[0]);
	const matches = loadMatches(tx);
	const remembered = loadLinks(tx);
	const journals = new Map<string, Op[]>();

	const planned = items.map(({ row, one }) => {
		const key = assignmentKey(head.report.event, one);
		const imported = IMPORTED_ROLES.has(one.role);
		const choices = imported ? choicesFor(one, matches, eventSeason) : [];
		return { row, one, key, ref: key.slice(0, 12), imported, choices };
	});

	// The owner's choices first, so that a proposal never takes a match that was asked for.
	const claimed = new Set<string>();
	const chosen = new Map<string, Choice>();
	const claim = (rowId: string, choice: Choice | undefined): boolean => {
		if (!choice || claimed.has(choice.matchId)) return false;
		claimed.add(choice.matchId);
		chosen.set(rowId, choice);
		return true;
	};
	const taken = new Set<string>();
	for (const item of planned) {
		const wanted = run.decisions.links[item.ref];
		if (!item.imported || !wanted) continue;
		const choice = item.choices.find((entry) => entry.matchId === wanted);
		if (!choice) throw new InvalidDecisionError('That match is not offered for this assignment');
		if (!claim(item.row.id, choice)) taken.add(item.row.id);
	}
	for (const item of planned) {
		if (!item.imported || run.decisions.links[item.ref] || run.decisions.skip?.[item.ref]) continue;
		const earlier = item.choices.find((choice) => choice.matchId === remembered.get(item.key));
		const free = item.choices.filter(
			(choice) => choice.date === null || choice.date === item.one.date
		);
		const suggested = suggestMatch(item.one, free);
		claim(item.row.id, earlier ?? free.find((choice) => choice.matchId === suggested));
	}

	const written = new Set<string>();
	const rows: AssignmentOutcome[] = planned.map((item) => {
		const choice = chosen.get(item.row.id);
		const ops: Op[] = [];
		const differs = !!choice && choice.date !== null && choice.date !== item.one.date;
		const fills =
			choice && !differs
				? fillMatch(tx, choice, item.one, inNetherlands, options, ops)
				: { date: null, time: null, score: null };
		if (ops.length > 0) written.add(choice!.matchId);
		journals.set(item.row.id, ops);
		return {
			rowId: item.row.id,
			ref: item.ref,
			assignment: item.one,
			imported: item.imported,
			status: 'skipped',
			reason: !item.imported
				? 'reserve'
				: !choice
					? taken.has(item.row.id)
						? 'match_taken'
						: 'not_linked'
					: differs
						? 'date_differs'
						: null,
			matchId: choice?.matchId ?? null,
			match: choice ? shown(choice) : null,
			choices: item.choices.map(shown),
			fills
		};
	});

	// The feedback is about the tournament: every match of a linked competition and season gets it.
	const reportOps: Op[] = [];
	const body = normaliseNote(head.report.notes);
	const tournamentOf = (choice: Choice) =>
		choice.row.competitionId
			? `${choice.row.competitionId} ${choice.row.seasonId}`
			: choice.matchId;
	const linked = [...chosen.values()];
	const tournaments = new Set(linked.map(tournamentOf));
	const notes = body
		? matches
				.filter((choice) => tournaments.has(tournamentOf(choice)))
				.map((choice) => {
					const note = writeNote(
						tx,
						run,
						choice,
						body,
						head.report.enteredBy,
						options,
						reportOps
					);
					if (note.status === 'added' || note.status === 'replaced') written.add(choice.matchId);
					return note;
				})
		: [];
	if (written.size > 0) reportOps.push(...keepOriginal(tx, head, run.now));
	for (const matchId of written) {
		reportOps.push({ op: 'revision_mark', matchId, revisionNo: latestRevision(tx, matchId) });
	}
	journals.set(headRow.id, reportOps);

	for (const row of rows) {
		if (!row.matchId) continue;
		const changed = written.has(row.matchId);
		const status: ImportRowStatus = changed
			? 'updated'
			: row.reason === 'date_differs'
				? 'skipped'
				: 'duplicate';
		row.status = status;
		if (!changed && row.reason === null) row.reason = 'unchanged';
	}

	const grades = new Map(
		linked.flatMap((choice) => {
			const { competitionId, seasonId } = choice.row;
			if (!competitionId) return [];
			const grade = {
				competition: choice.competition ?? '',
				season: choice.season,
				score10: findTournamentGrade(tx, competitionId, seasonId)?.score10 ?? null
			};
			return [[`${competitionId} ${seasonId}`, grade] as const];
		})
	);

	return {
		report: head.report,
		rows,
		notes,
		grades: [...grades.values()],
		totals: {
			dated: rows.filter((row) => row.fills.date !== null).length,
			updated: written.size,
			notes: notes.filter((note) => note.status === 'added' || note.status === 'replaced').length,
			reserve: rows.filter((row) => !row.imported).length,
			unlinked: rows.filter((row) => row.imported && !row.matchId).length
		},
		journals
	};
}
