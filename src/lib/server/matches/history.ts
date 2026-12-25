// A match's values and its revision history as text the owner can read: names instead of ids,
// Dutch words and dates, and per revision what differs from the one before it.

import { GRADE_SOURCES } from '../../enums';
import { formatDate } from '../../format';
import { nl } from '../../i18n/nl';
import { gradeText } from '../../match-form';
import { formatLocalDateTime } from '../../time';
import type { AppDatabase } from '../db/client';
import { listRevisions } from '../db/match-queries';
import {
	RESTORABLE_GRADE_FIELDS,
	RESTORABLE_MATCH_FIELDS,
	type RestorableMatchField
} from '../db/matches';
import { snapshotNotes, type MatchSnapshot } from '../db/revisions';
import { competition, person, season, team, tournament, tournamentDay, venue } from '../db/schema';

export interface Change {
	label: string;
	before: string;
	after: string;
}

export interface HistoryEntry {
	revisionNo: number;
	/** Local date and time. */
	at: string;
	reason: string;
	changes: Change[];
}

const EMPTY = nl.history.empty;

const euros = (cents: number) => `€ ${(cents / 100).toFixed(2).replace('.', ',')}`;

/** Returns the text of one field of a match. Names of soft deleted rows are still found. */
export function fieldFormatter(
	db: AppDatabase
): (field: RestorableMatchField, value: unknown) => string {
	const names = new Map<string, string>(
		[
			...db.select({ id: tournament.id, name: tournament.name }).from(tournament).all(),
			...db
				.select({ id: tournamentDay.id, name: tournamentDay.dayDate })
				.from(tournamentDay)
				.all()
				.map((row) => ({ id: row.id, name: formatDate(row.name) })),
			...db.select({ id: season.id, name: season.label }).from(season).all(),
			...db.select({ id: competition.id, name: competition.name }).from(competition).all(),
			...db.select({ id: team.id, name: team.name }).from(team).all(),
			...db.select({ id: venue.id, name: venue.name }).from(venue).all(),
			...db.select({ id: person.id, name: person.displayName }).from(person).all()
		].map((row) => [row.id, row.name])
	);
	const words: Partial<Record<RestorableMatchField, Record<string, string>>> = {
		scope: nl.matches.scopes,
		discipline: nl.matches.disciplines,
		status: nl.matches.statuses,
		role: nl.matchList.roles
	};
	return (field, value) => {
		if (value === null || value === undefined || value === '') return EMPTY;
		const text = String(value);
		if (field.endsWith('Id')) return names.get(text) ?? text;
		if (field === 'matchDate') return formatDate(text);
		if (field === 'kickoffAt') return formatLocalDateTime(text);
		if (field === 'feeCents' || field === 'travelCostCents') return euros(Number(value));
		if (field === 'travelKm' || field === 'legacyOverallGrade') return gradeText(Number(value));
		return words[field]?.[text] ?? text;
	};
}

type SnapshotGrade = MatchSnapshot['grades'][number];

function liveGrades(snapshot: MatchSnapshot | undefined): Map<string, SnapshotGrade> {
	return new Map(
		(snapshot?.grades ?? [])
			.filter((grade) => grade.deleted_at === null)
			.map((grade) => [String(grade.source), grade])
	);
}

function describeGrade(grade: SnapshotGrade | undefined): string {
	if (!grade) return EMPTY;
	let text = gradeText(Number(grade.score_10));
	if (grade.raw_total !== null && grade.raw_max !== null) {
		text += ` (${nl.history.points
			.replace('{total}', String(grade.raw_total))
			.replace('{max}', String(grade.raw_max))})`;
	}
	return text;
}

function gradeChanges(before: MatchSnapshot | undefined, after: MatchSnapshot): Change[] {
	const old = liveGrades(before);
	const now = liveGrades(after);
	return GRADE_SOURCES.flatMap((source) => {
		const a = old.get(source);
		const b = now.get(source);
		const same =
			a === b ||
			(a !== undefined &&
				b !== undefined &&
				RESTORABLE_GRADE_FIELDS.every(({ column }) => a[column] === b[column]));
		if (same) return [];
		const from = describeGrade(a);
		let to = describeGrade(b);
		// Only something that is not shown changed, such as the item scores.
		if (from === to) to = `${to} (${nl.history.detailsChanged})`;
		const label = nl.history.grade.replace('{source}', nl.history.sources[source]);
		return [{ label, before: from, after: to }];
	});
}

function noteChanges(before: MatchSnapshot | undefined, after: MatchSnapshot): Change[] {
	const old = before ? snapshotNotes(before) : undefined;
	const now = snapshotNotes(after);
	return GRADE_SOURCES.flatMap((source) => {
		const from = old?.get(source)?.body ?? '';
		const to = now.get(source)?.body ?? '';
		if (from === to) return [];
		const label = nl.history.note.replace('{source}', nl.history.sources[source]);
		return [{ label, before: from || EMPTY, after: to || EMPTY }];
	});
}

/** Newest first. The first revision is compared with an empty match. */
export function buildHistory(db: AppDatabase, matchId: string): HistoryEntry[] {
	const format = fieldFormatter(db);
	const revisions = listRevisions(db, matchId);
	return revisions.map((revision, index) => {
		const previous = revisions[index + 1]?.snapshot;
		const current = revision.snapshot;
		const changes = RESTORABLE_MATCH_FIELDS.flatMap(({ key, column }) => {
			const before = previous?.match[column] ?? null;
			const after = current.match[column] ?? null;
			return before === after
				? []
				: [
						{
							label: nl.history.fields[key],
							before: format(key, before),
							after: format(key, after)
						}
					];
		});
		return {
			revisionNo: revision.revisionNo,
			at: formatLocalDateTime(revision.createdAt),
			reason: nl.history.reasons[revision.reason],
			changes: [...changes, ...gradeChanges(previous, current), ...noteChanges(previous, current)]
		};
	});
}
