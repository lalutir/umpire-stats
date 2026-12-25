import { error, fail, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { countCardsMissing } from '$lib/server/db/match-queries';
import { decisionsFrom, decisionsToSearch } from '$lib/server/import/decisions';
import { isOwner, runContext } from '$lib/server/import/http';
import {
	applyRun,
	discardRun,
	getRun,
	previewRun,
	RunNotFoundError,
	RunStateError,
	storedFiles,
	undoRun,
	UndoBlockedError
} from '$lib/server/import/runs';
import { InvalidDecisionError, NO_DECISIONS } from '$lib/server/import/types';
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
		stored = getRun(ctx.db, runId);
	} catch (cause) {
		if (cause instanceof RunNotFoundError) error(404, nl.import.run.notFound);
		throw cause;
	}
	const { run, rows } = stored;
	const head = {
		id: run.id,
		status: run.status,
		startedText: formatLocalDateTime(run.startedAt),
		counts: {
			created: run.rowsCreated,
			updated: run.rowsUpdated,
			skipped: run.rowsSkipped,
			failed: run.rowsFailed
		}
	};

	if (run.status !== 'previewed') {
		return {
			run: head,
			preview: null,
			files: storedFiles(rows),
			cardsMissing: countCardsMissing(ctx.db),
			staleChoice: false
		};
	}

	// The preview is computed on every visit with the choices in the URL, and rolled back.
	let decisions = decisionsFrom(internalQuery(url.searchParams).entries());
	let staleChoice = false;
	let outcome;
	try {
		outcome = previewRun(ctx.db, runId, decisions, ctx.now().toISOString()).outcome;
	} catch (cause) {
		if (!(cause instanceof InvalidDecisionError)) throw cause;
		staleChoice = true;
		decisions = NO_DECISIONS;
		outcome = previewRun(ctx.db, runId, decisions, ctx.now().toISOString()).outcome;
	}

	const events = markNamed(outcome.events ?? []);
	return {
		run: head,
		files: outcome.files,
		preview: {
			totals: outcome.totals,
			groups: outcome.groups.map((group) => ({
				...group,
				whenText: formatLocalDateTime(group.kickoffAt),
				event: events.find((entry) => entry.ref === group.id) ?? null
			})),
			// Only names with something to choose are asked about.
			names: outcome.names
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
					choice: name.action === 'alias' ? name.choice : 'new'
				}))
		},
		cardsMissing: null,
		staleChoice
	};
};

export const actions: Actions = {
	[ACTION.confirm]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const decisions = decisionsFrom((await readForm(event.request)).entries());
		try {
			applyRun(runContext(event, event.locals.user.id), runId, decisions);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			if (cause instanceof InvalidDecisionError) {
				return fail(400, { message: nl.import.run.staleChoice });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/${runId}`));
	},

	// Shows the preview again with the choices made so far (they travel in the URL).
	[ACTION.refresh]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const search = decisionsToSearch(decisionsFrom((await readForm(event.request)).entries()));
		const query = search.toString();
		redirect(303, toPublic(query ? `/import/${runId}?${query}` : `/import/${runId}`));
	},

	[ACTION.discard]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			discardRun(runContext(event, event.locals.user.id), runId);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/${runId}`));
	},

	[ACTION.undo]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			const { matchesHidden } = undoRun(runContext(event, event.locals.user.id), runId);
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
