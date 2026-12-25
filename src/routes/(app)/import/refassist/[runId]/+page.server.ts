import { error, fail, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { formatDate } from '$lib/format';
import { formatLocalDateTime } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { decisionsFrom, decisionsToSearch } from '$lib/server/import/decisions';
import { isOwner, runContext } from '$lib/server/import/http';
import {
	applyRefassistRun,
	discardRefassistRun,
	getRefassistRun,
	previewRefassistRun,
	storedRefassistRows,
	storedRefassistSummary,
	undoRefassistRun
} from '$lib/server/import/refassist/lifecycle';
import { RunNotFoundError, RunStateError, UndoBlockedError } from '$lib/server/import/runs';
import { InvalidDecisionError, NO_DECISIONS, type Decisions } from '$lib/server/import/types';
import { markNamed } from '$lib/server/tournaments/suggest';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

function runIdOf(params: { runId: string }): string {
	if (!isUuidV7(params.runId)) error(404, nl.import.run.notFound);
	return params.runId;
}

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const runId = runIdOf(params);
	const ctx = getAuthContext();

	let stored;
	try {
		stored = getRefassistRun(ctx.db, runId);
	} catch (cause) {
		if (cause instanceof RunNotFoundError) error(404, nl.import.run.notFound);
		throw cause;
	}
	const { run, rows } = stored;
	const head = {
		id: run.id,
		status: run.status,
		filename: run.filename,
		startedText: formatLocalDateTime(run.startedAt)
	};

	// The preview is computed on every visit with the choices in the URL, and rolled back.
	const previewWith = (decisions: Decisions) =>
		previewRefassistRun(ctx.db, runId, decisions, ctx.now().toISOString()).outcome;

	const previewing = run.status === 'previewed';
	let staleChoice = false;
	let outcome = null;
	if (previewing) {
		try {
			outcome = previewWith(decisionsFrom(internalQuery(url.searchParams).entries()));
		} catch (cause) {
			if (!(cause instanceof InvalidDecisionError)) throw cause;
			staleChoice = true;
			outcome = previewWith(NO_DECISIONS);
		}
	}
	const summary = outcome ?? storedRefassistSummary(run);
	const day = (date: string | null) => (date ? formatDate(date) : null);

	return {
		run: head,
		previewing,
		staleChoice,
		totals: summary?.totals ?? null,
		events: markNamed(outcome?.events ?? []),
		splits: outcome?.splits ?? [],
		competitions: outcome?.competitions ?? [],
		missing: (summary?.missing ?? []).map((entry) => ({ ...entry, date: day(entry.date) })),
		tournaments: (summary?.tournaments ?? []).map((entry) => ({
			title: entry.title,
			from: day(entry.from),
			to: day(entry.to)
		})),
		// Only names with something to choose are asked about.
		names: (outcome?.names ?? [])
			.filter((name) => name.candidates.length > 0)
			.map((name) => ({
				refId: name.refId,
				kind: name.kind,
				printed: name.printed,
				candidates: name.candidates.map((candidate) => ({
					id: candidate.id,
					displayName: candidate.displayName,
					percent: Math.round(candidate.score * 100)
				})),
				choice: name.action === 'alias' && name.choice ? name.choice : 'new'
			})),
		rows: (outcome?.rows ?? storedRefassistRows(rows)).map((row) => ({
			...row,
			date: day(row.date),
			links: row.links.map((link) => ({ ...link, date: day(link.date) })),
			diffs: row.diffs.map((diff) =>
				diff.field === 'date'
					? {
							...diff,
							before: diff.before?.length === 10 ? formatDate(diff.before) : diff.before,
							after: diff.after?.length === 10 ? formatDate(diff.after) : diff.after
						}
					: diff
			)
		}))
	};
};

export const actions: Actions = {
	[ACTION.confirm]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const decisions = decisionsFrom((await readForm(event.request)).entries());
		try {
			applyRefassistRun(runContext(event, event.locals.user.id), runId, decisions);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			if (cause instanceof InvalidDecisionError) {
				return fail(400, { message: nl.import.run.staleChoice });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/refassist/${runId}`));
	},

	// Shows the preview again with the choices made so far (they travel in the URL).
	[ACTION.refresh]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const search = decisionsToSearch(decisionsFrom((await readForm(event.request)).entries()));
		const query = search.toString();
		redirect(303, toPublic(query ? `/import/refassist/${runId}?${query}` : `/import/refassist/${runId}`));
	},

	[ACTION.discard]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			discardRefassistRun(runContext(event, event.locals.user.id), runId);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/refassist/${runId}`));
	},

	[ACTION.undo]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			const { matchesHidden } = undoRefassistRun(runContext(event, event.locals.user.id), runId);
			return { undone: matchesHidden };
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			if (cause instanceof UndoBlockedError) {
				return fail(409, { blocked: cause.matchIds.length });
			}
			throw cause;
		}
	}
};
