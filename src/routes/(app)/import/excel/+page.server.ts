import { fail, redirect } from '@sveltejs/kit';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { createExcelRun, listExcelRuns } from '$lib/server/import/excel/lifecycle';
import { uploadErrorMessage } from '$lib/server/import/excel/messages';
import { isOwner, runContext } from '$lib/server/import/http';
import { MAX_XLSX_BYTES, MAX_XLSX_MB } from '$lib/server/import/limits';
import { ExcelUploadError } from '$lib/server/import/xlsx/errors';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

/** What a multipart body adds around one file (boundary lines and the field header). */
const FORM_OVERHEAD_BYTES = 64 * 1024;

export const load: PageServerLoad = ({ locals }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	return {
		runs: listExcelRuns(db).map((run) => ({
			id: run.id,
			status: run.status,
			startedAt: run.startedAt,
			startedText: formatLocalDateTime(run.startedAt),
			rows: run.rowsTotal,
			filename: run.filename
		})),
		maxMb: MAX_XLSX_MB
	};
};

export const actions: Actions = {
	// Reads the workbook, keeps every sheet row raw, and sends the owner to the preview. Nothing is
	// written to matches or grades here: that happens when the preview is confirmed.
	[ACTION.upload]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.importExcel.upload.unauthorised });
		const tooLarge = fail(400, {
			message: fill(nl.importExcel.upload.tooLarge, { mb: MAX_XLSX_MB })
		});
		// Refuse a body that says it is too big before it is read at all.
		const declared = Number(event.request.headers.get('content-length'));
		if (Number.isFinite(declared) && declared > MAX_XLSX_BYTES + FORM_OVERHEAD_BYTES) {
			return tooLarge;
		}

		const file = (await readForm(event.request)).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { message: nl.importExcel.upload.noFile });
		}
		if (file.size > MAX_XLSX_BYTES) return tooLarge;

		const bytes = new Uint8Array(await file.arrayBuffer());
		let runId: string;
		try {
			runId = createExcelRun(runContext(event, event.locals.user.id), {
				name: file.name,
				bytes
			}).runId;
		} catch (cause) {
			if (cause instanceof ExcelUploadError) {
				return fail(400, { message: uploadErrorMessage(cause) });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/excel/${runId}`));
	}
};
