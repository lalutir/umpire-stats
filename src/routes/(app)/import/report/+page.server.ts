import { fail, redirect } from '@sveltejs/kit';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { isOwner, runContext } from '$lib/server/import/http';
import { MAX_FILE_BYTES, MAX_FILE_MB } from '$lib/server/import/limits';
import { createReportRun, listReportRuns } from '$lib/server/import/report/lifecycle';
import { ReportUploadError } from '$lib/server/import/report/parse';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

/** What a multipart body adds around one file (boundary lines and the field header). */
const FORM_OVERHEAD_BYTES = 64 * 1024;

const problem = (code: ReportUploadError['code']) =>
	fill(nl.importReport.errors[code], { mb: MAX_FILE_MB });

export const load: PageServerLoad = ({ locals }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	return {
		runs: listReportRuns(db).map((run) => ({
			id: run.id,
			status: run.status,
			startedAt: run.startedAt,
			startedText: formatLocalDateTime(run.startedAt),
			rows: run.rowsTotal,
			filename: run.filename
		})),
		maxMb: MAX_FILE_MB
	};
};

export const actions: Actions = {
	// Reads the report, keeps the raw rows and the original, and sends the owner to the preview.
	// Nothing is written to matches until the preview is confirmed.
	[ACTION.upload]: async (event) => {
		if (!isOwner(event.locals)) {
			return fail(403, { message: nl.importReport.upload.unauthorised });
		}
		// Refuse a body that says it is too big before it is read at all.
		const declared = Number(event.request.headers.get('content-length'));
		if (Number.isFinite(declared) && declared > MAX_FILE_BYTES + FORM_OVERHEAD_BYTES) {
			return fail(400, { message: problem('too_large') });
		}

		const file = (await readForm(event.request)).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { message: problem('no_file') });
		}
		if (file.size > MAX_FILE_BYTES) return fail(400, { message: problem('too_large') });

		const bytes = new Uint8Array(await file.arrayBuffer());
		let runId: string;
		try {
			const context = runContext(event, event.locals.user.id);
			runId = (await createReportRun(context, { name: file.name, bytes })).runId;
		} catch (cause) {
			if (cause instanceof ReportUploadError) {
				return fail(400, { message: problem(cause.code) });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/report/${runId}`));
	}
};
