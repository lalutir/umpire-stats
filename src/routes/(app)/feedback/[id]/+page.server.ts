import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { parseFields } from '$lib/competition-form';
import { feedbackEntryForm, pointForm, revisionSeen } from '$lib/feedback-form';
import { formatDate } from '$lib/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import {
	FeedbackEntryError,
	FeedbackEntryNotFoundError,
	getFeedbackEntry,
	linkedMatches,
	listFeedbackRevisions,
	restoreFeedbackEntry,
	setPointStatus,
	softDeleteFeedbackEntry,
	updateFeedbackEntry,
	type FeedbackWriteOptions
} from '$lib/server/db/feedback-entries';
import type { FeedbackEntrySnapshot } from '$lib/server/db/revisions';
import { matchLabel, postedValues } from '$lib/server/feedback-page';
import { isOwner } from '$lib/server/import/http';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

const text = nl.feedback;
type Field = keyof typeof text.fields;

/** Per revision the fields that differ from the one before it, as the owner reads them. */
function history(entryId: string) {
	const { db } = getAuthContext();
	const revisions = listFeedbackRevisions(db, entryId);
	const snapshots = revisions.map(
		(revision) => (JSON.parse(revision.snapshotJson) as FeedbackEntrySnapshot).entry
	);
	const matchIds = [...new Set(snapshots.flatMap((entry) => (entry.match_id as string) ?? []))];
	const matches = new Map(
		linkedMatches(db, matchIds).map((found) => [found.id, matchLabel(found)])
	);
	const words: Partial<Record<Field, Record<string, string>>> = {
		from_kind: text.froms,
		type: text.types,
		item: nl.matches.items,
		point_status: text.statuses
	};
	const shown = (field: Field, value: unknown) => {
		if (value === null || value === undefined) return nl.history.empty;
		if (field === 'entry_date') return formatDate(String(value));
		if (field === 'match_id') return matches.get(String(value)) ?? nl.history.empty;
		return words[field]?.[String(value)] ?? String(value);
	};
	return revisions
		.map((revision, index) => ({
			revisionNo: revision.revisionNo,
			at: formatLocalDateTime(revision.createdAt),
			reason: nl.history.reasons[revision.reason as keyof typeof nl.history.reasons],
			changes: (Object.keys(text.fields) as Field[])
				.filter(
					(field) => (snapshots[index][field] ?? null) !== (snapshots[index - 1]?.[field] ?? null)
				)
				.map((field) => ({
					label: text.fields[field],
					value: shown(field, snapshots[index][field])
				}))
		}))
		.reverse();
}

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const entry = isUuidV7(params.id)
		? getFeedbackEntry(db, params.id, { includeDeleted: true })
		: null;
	if (!entry) error(404);

	const choices = linkedMatches(db);
	// A link to a match deleted since stays selectable.
	if (entry.match?.deleted) choices.unshift(entry.match);
	const entries = history(entry.id);
	const done = internalQuery(url.searchParams).get('done');
	return {
		id: entry.id,
		deleted: entry.deletedAt !== null,
		type: entry.type as keyof typeof text.types,
		status: entry.pointStatus ?? '',
		date: formatDate(entry.entryDate),
		from: entry.fromKind as keyof typeof text.froms,
		fromName: entry.fromName,
		item: entry.item as keyof typeof nl.matches.items | null,
		text: entry.text,
		match: entry.match && { id: entry.match.id, label: matchLabel(entry.match) },
		values: {
			date: entry.entryDate,
			from: entry.fromKind,
			fromName: entry.fromName ?? '',
			type: entry.type,
			item: entry.item ?? '',
			match: entry.matchId ?? '',
			text: entry.text
		} as Record<string, string>,
		matches: choices.map((found) => ({ value: found.id, label: matchLabel(found) })),
		latest: entries[0]?.revisionNo ?? 0,
		history: entries,
		done: done && Object.hasOwn(text.done, done) ? (done as keyof typeof text.done) : null
	};
};

const refuse = (
	status: number,
	errors: Record<string, string>,
	values: Record<string, string> = {}
) => fail(status, { errors, values });

/** Runs one write for the logged-in owner and goes back to the entry with what happened. */
async function change(
	{ locals, params, request }: RequestEvent,
	write: (
		values: Record<string, string>,
		options: FeedbackWriteOptions
	) => keyof typeof text.done | ReturnType<typeof refuse>
) {
	if (!isOwner(locals)) return refuse(403, { _form: 'unauthorised' });
	if (!isUuidV7(params.id)) error(404);
	const values = await postedValues(request);
	const { now } = getAuthContext();
	let done: keyof typeof text.done | ReturnType<typeof refuse>;
	try {
		done = write(values, { now: () => now().toISOString(), changedBy: locals.user.id });
	} catch (cause) {
		if (cause instanceof FeedbackEntryNotFoundError) error(404);
		if (cause instanceof FeedbackEntryError) {
			return refuse(409, { [cause.field]: cause.code }, values);
		}
		throw cause;
	}
	if (typeof done !== 'string') return done;
	redirect(303, toPublic(`/feedback/${params.id}?done=${done}`));
}

export const actions: Actions = {
	[ACTION.save]: (event) =>
		change(event, (values, options) => {
			const seen = revisionSeen.safeParse(values);
			if (!seen.success) return refuse(400, { _form: 'invalid' }, values);
			const parsed = parseFields(feedbackEntryForm, values);
			if (!parsed.ok) return refuse(400, parsed.errors, values);
			const { db } = getAuthContext();
			const id = event.params.id;
			const { changed } = updateFeedbackEntry(db, id, parsed.data, seen.data.revision, options);
			return changed ? 'saved' : 'unchanged';
		}),
	[ACTION.point]: (event) =>
		change(event, (values, options) => {
			const parsed = pointForm.safeParse(values);
			if (!parsed.success) return refuse(400, { _form: 'invalid' });
			const { db } = getAuthContext();
			const { changed } = setPointStatus(db, event.params.id, parsed.data.status, options);
			return changed ? 'saved' : 'unchanged';
		}),
	[ACTION.delete]: (event) =>
		change(event, (_, options) => {
			softDeleteFeedbackEntry(getAuthContext().db, event.params.id, options);
			return 'deleted';
		}),
	[ACTION.undelete]: (event) =>
		change(event, (_, options) => {
			restoreFeedbackEntry(getAuthContext().db, event.params.id, options);
			return 'undeleted';
		})
};
