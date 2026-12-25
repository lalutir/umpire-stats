import { fail, redirect } from '@sveltejs/kit';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { countCardsMissing } from '$lib/server/db/match-queries';
import { isOwner, runContext } from '$lib/server/import/http';
import {
	MAX_FILE_BYTES,
	MAX_FILE_MB,
	MAX_FILES,
	MAX_TOTAL_BYTES
} from '$lib/server/import/limits';
import { createUploadRun, listRuns } from '$lib/server/import/runs';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	return {
		runs: listRuns(db).map((run) => ({
			id: run.id,
			status: run.status,
			startedAt: run.startedAt,
			startedText: formatLocalDateTime(run.startedAt),
			files: run.rowsTotal
		})),
		cardsMissing: countCardsMissing(db),
		maxFiles: MAX_FILES,
		maxFileMb: MAX_FILE_MB
	};
};

export const actions: Actions = {
	// Reads every file, keeps the raw rows, and sends the owner to the preview. Nothing is
	// written to matches or grades here: that happens when the preview is confirmed.
	[ACTION.upload]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.import.upload.unauthorised });
		const form = await readForm(event.request);
		// A browser sends an empty part when no file was chosen.
		const chosen = form.getAll('files').filter((value): value is File => value instanceof File && value.size > 0);
		if (chosen.length === 0) return fail(400, { message: nl.import.upload.noFiles });
		if (chosen.length > MAX_FILES) {
			return fail(400, { message: fill(nl.import.upload.tooMany, { max: MAX_FILES }) });
		}
		let total = 0;
		for (const file of chosen) {
			if (file.size > MAX_FILE_BYTES) {
				return fail(400, { message: fill(nl.import.upload.tooLarge, { name: file.name.slice(0, 100), mb: MAX_FILE_MB }) });
			}
			total += file.size;
		}
		if (total > MAX_TOTAL_BYTES) {
			return fail(400, { message: fill(nl.import.upload.tooBig, { mb: MAX_TOTAL_BYTES / (1024 * 1024) }) });
		}

		const files = await Promise.all(
			chosen.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))
		);
		const { runId } = await createUploadRun(runContext(event, event.locals.user.id), files);
		redirect(303, toPublic(`/import/${runId}`));
	}
};
