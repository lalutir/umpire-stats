import { error, fail, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { decisionsFrom, decisionsToSearch } from '$lib/server/import/decisions';
import { rowRef } from '$lib/server/import/excel/execute';
import {
	applyExcelRun,
	discardExcelRun,
	getExcelRun,
	previewExcelRun,
	storedExcelRows,
	storedExcelSummary,
	undoExcelRun,
	type StoredSummary
} from '$lib/server/import/excel/lifecycle';
import type { ExcelRowOutcome } from '$lib/server/import/excel/types';
import { isOwner, runContext } from '$lib/server/import/http';
import { RunNotFoundError, RunStateError, UndoBlockedError } from '$lib/server/import/runs';
import { attachmentsDir } from '$lib/server/import/storage';
import { InvalidDecisionError, NO_DECISIONS, type Decisions } from '$lib/server/import/types';
import { ACTION, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

function runIdOf(params: { runId: string }): string {
	if (!isUuidV7(params.runId)) error(404, nl.import.run.notFound);
	return params.runId;
}

/** The rows the owner can decide about: a held (shifted) row and a row with a match to link to. */
function decisionRowsOf(rows: ExcelRowOutcome[]) {
	return rows
		.filter((row) => row.externalId && (row.shifted || row.links.length > 0))
		.map((row) => ({
			ref: rowRef(row.externalId!),
			rowNo: row.rowNo,
			sheet: row.sheet,
			season: row.season,
			seq: row.seq,
			partner: row.partner,
			kind: row.shifted ? ('shifted' as const) : ('link' as const),
			needsDecision: row.needsDecision !== null,
			// The value of the radio that is checked: what the preview did with the row.
			choice: row.shifted
				? row.reason === 'shifted_kept'
					? 'keep'
					: 'apply'
				: (row.chosenLink ?? 'new'),
			shifted: row.shifted,
			diffs: row.diffs,
			links: row.links
		}))
		.sort((a, b) => Number(b.needsDecision) - Number(a.needsDecision) || a.rowNo - b.rowNo);
}

function viewOf(rows: ExcelRowOutcome[], summary: Omit<StoredSummary, 'names'> | null) {
	return {
		totals: summary?.totals ?? null,
		warnings: summary?.warnings ?? [],
		tournaments: summary?.tournaments ?? [],
		problems: rows
			.filter((row) => row.status === 'failed')
			.map((row) => ({
				rowNo: row.rowNo,
				sheet: row.sheet,
				reason: row.reason,
				season: row.season
			})),
		notes: rows
			.filter((row) => row.status !== 'failed' && row.flags.length > 0)
			.map((row) => ({ rowNo: row.rowNo, sheet: row.sheet, flags: row.flags })),
		rows: rows.map((row) => ({
			rowNo: row.rowNo,
			sheet: row.sheet,
			season: row.season,
			seq: row.seq,
			partner: row.partner,
			grades: row.grades,
			status: row.status,
			reason: row.reason,
			target: row.target
		}))
	};
}

export const load: PageServerLoad = ({ locals, params, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const runId = runIdOf(params);
	const ctx = getAuthContext();

	let stored;
	try {
		stored = getExcelRun(ctx.db, runId);
	} catch (cause) {
		if (cause instanceof RunNotFoundError) error(404, nl.import.run.notFound);
		throw cause;
	}
	const { run, rows } = stored;
	const head = {
		id: run.id,
		status: run.status,
		filename: run.filename,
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
			previewing: false as const,
			names: [],
			decisionRows: [],
			staleChoice: false,
			...viewOf(storedExcelRows(rows), storedExcelSummary(run))
		};
	}

	// The preview is computed on every visit with the choices in the URL, and rolled back.
	const previewWith = (decisions: Decisions) =>
		previewExcelRun(
			{ db: ctx.db, attachmentsDir: attachmentsDir() },
			runId,
			decisions,
			ctx.now().toISOString()
		).outcome;
	let staleChoice = false;
	let outcome;
	try {
		outcome = previewWith(decisionsFrom(internalQuery(url.searchParams).entries()));
	} catch (cause) {
		if (!(cause instanceof InvalidDecisionError)) throw cause;
		staleChoice = true;
		outcome = previewWith(NO_DECISIONS);
	}

	return {
		run: head,
		previewing: true as const,
		staleChoice,
		// Only names with something to choose are asked about.
		names: outcome.names
			.filter((name) => name.candidates.length > 0)
			.map((name) => ({
				refId: name.refId,
				kind: 'person' as const,
				printed: name.printed,
				candidates: name.candidates.map((candidate) => ({
					id: candidate.id,
					displayName: candidate.displayName,
					percent: Math.round(candidate.score * 100)
				})),
				choice: name.action === 'alias' && name.choice ? name.choice : 'new'
			})),
		decisionRows: decisionRowsOf(outcome.rows),
		...viewOf(outcome.rows, outcome)
	};
};

export const actions: Actions = {
	[ACTION.confirm]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const decisions = decisionsFrom((await readForm(event.request)).entries());
		try {
			applyExcelRun(runContext(event, event.locals.user.id), runId, decisions);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			if (cause instanceof InvalidDecisionError) {
				return fail(400, { message: nl.import.run.staleChoice });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/excel/${runId}`));
	},

	// Shows the preview again with the choices made so far (they travel in the URL).
	[ACTION.refresh]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		const search = decisionsToSearch(decisionsFrom((await readForm(event.request)).entries()));
		const query = search.toString();
		redirect(303, toPublic(query ? `/import/excel/${runId}?${query}` : `/import/excel/${runId}`));
	},

	[ACTION.discard]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			discardExcelRun(runContext(event, event.locals.user.id), runId);
		} catch (cause) {
			if (cause instanceof RunStateError) {
				return fail(409, { message: nl.import.run.alreadyClosed });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/excel/${runId}`));
	},

	[ACTION.undo]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.run.unauthorised });
		const runId = runIdOf(event.params);
		try {
			const { matchesHidden } = undoExcelRun(runContext(event, event.locals.user.id), runId);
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
