import { error, fail, redirect } from '@sveltejs/kit';
import { formatDate, formatGrade } from '$lib/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { decisionsFrom, decisionsToSearch } from '$lib/server/import/decisions';
import { isOwner, runContext } from '$lib/server/import/http';
import {
	applyReportRun,
	discardReportRun,
	getReportRun,
	previewReportRun,
	storedReportSummary,
	undoReportRun
} from '$lib/server/import/report/lifecycle';
import type { MatchChoice } from '$lib/server/import/report/types';
import { RunNotFoundError, RunStateError, UndoBlockedError } from '$lib/server/import/runs';
import { InvalidDecisionError, NO_DECISIONS, type Decisions } from '$lib/server/import/types';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

function runIdOf(params: { runId: string }): string {
	if (!isUuidV7(params.runId)) error(404, nl.import.run.notFound);
	return params.runId;
}

const day = (date: string | null) => (date ? formatDate(date) : null);
const shown = (choice: MatchChoice) => ({ ...choice, date: day(choice.date) });

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const runId = runIdOf(params);
	const ctx = getAuthContext();

	let stored;
	try {
		stored = getReportRun(ctx.db, runId);
	} catch (cause) {
		if (cause instanceof RunNotFoundError) error(404, nl.import.run.notFound);
		throw cause;
	}
	const { run } = stored;

	// The preview is computed on every visit with the choices in the URL, and rolled back.
	const previewWith = (decisions: Decisions) =>
		previewReportRun(ctx.db, runId, decisions, ctx.now().toISOString()).outcome;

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
	const summary = outcome ?? storedReportSummary(run);

	return {
		run: {
			id: run.id,
			status: run.status,
			filename: run.filename,
			startedText: formatLocalDateTime(run.startedAt)
		},
		previewing,
		staleChoice,
		report: summary?.report ?? null,
		totals: summary?.totals ?? null,
		grades: (summary?.grades ?? []).map((grade) => ({
			competition: grade.competition,
			season: grade.season,
			score: grade.score10 === null ? null : formatGrade(grade.score10)
		})),
		rows: (summary?.rows ?? []).map((row) => ({
			...row,
			assignment: { ...row.assignment, date: formatDate(row.assignment.date) },
			match: row.match ? shown(row.match) : null,
			choices: row.choices.map(shown),
			fills: { ...row.fills, date: day(row.fills.date) }
		})),
		notes: (summary?.notes ?? []).map((note) => ({ ...note, match: shown(note.match) }))
	};
};

export const actions: Actions = {
	[ACTION.confirm]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const decisions = decisionsFrom((await readForm(event.request)).entries());
		try {
			applyReportRun(runContext(event, event.locals.user.id), runId, decisions);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			if (cause instanceof InvalidDecisionError) {
				return fail(400, { message: nl.import.run.staleChoice });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/report/${runId}`));
	},

	// Shows the preview again with the choices made so far (they travel in the URL).
	[ACTION.refresh]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const search = decisionsToSearch(decisionsFrom((await readForm(event.request)).entries()));
		const query = search.toString();
		const path = `/import/report/${runId}`;
		redirect(303, toPublic(query ? `${path}?${query}` : path));
	},

	[ACTION.discard]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			discardReportRun(runContext(event, event.locals.user.id), runId);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/report/${runId}`));
	},

	[ACTION.undo]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			undoReportRun(runContext(event, event.locals.user.id), runId);
			return { undone: true };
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
