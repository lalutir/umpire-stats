import { error, redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { isUuidV7 } from '$lib/uuid';
import { getAuthContext } from '$lib/server/auth/context';
import { verifyExcelRun } from '$lib/server/import/excel/verify';
import { isOwner } from '$lib/server/import/http';
import { RunNotFoundError, RunStateError } from '$lib/server/import/runs';
import { toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

// The report is computed from the database every time it is opened; nothing is stored.
export const load: PageServerLoad = ({ locals, params }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	if (!isUuidV7(params.runId)) error(404, nl.import.run.notFound);
	try {
		return { runId: params.runId, report: verifyExcelRun(getAuthContext().db, params.runId) };
	} catch (cause) {
		if (cause instanceof RunNotFoundError) error(404, nl.import.run.notFound);
		// A preview has no matches yet and an undone run has none left: say so on the page.
		if (cause instanceof RunStateError) return { runId: params.runId, report: null };
		throw cause;
	}
};
