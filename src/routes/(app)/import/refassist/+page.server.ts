import { fail, redirect } from '@sveltejs/kit';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import { formatLocalDateTime } from '$lib/time';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import { isOwner, runContext } from '$lib/server/import/http';
import { MAX_REFASSIST_BYTES, MAX_REFASSIST_MB } from '$lib/server/import/limits';
import { createRefassistRun, listRefassistRuns } from '$lib/server/import/refassist/lifecycle';
import { refassistUploadMessage } from '$lib/server/import/refassist/messages';
import { RefassistUploadError } from '$lib/server/import/refassist/parse';
import { ACTION, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

/** What a multipart body adds around one file (boundary lines and the field header). */
const FORM_OVERHEAD_BYTES = 64 * 1024;

export const load: PageServerLoad = ({ locals }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	return {
		runs: listRefassistRuns(db).map((run) => ({
			id: run.id,
			status: run.status,
			startedAt: run.startedAt,
			startedText: formatLocalDateTime(run.startedAt),
			cards: run.rowsTotal,
			filename: run.filename
		})),
		maxMb: MAX_REFASSIST_MB
	};
};

export const actions: Actions = {
	// Reads the saved page, keeps the fields of each card, and sends the owner to the preview. The
	// page itself is not stored and nothing is written to matches until the preview is confirmed.
	[ACTION.upload]: async (event) => {
		if (!isOwner(event.locals)) {
			return fail(403, { message: nl.importRefassist.upload.unauthorised });
		}
		const tooLarge = fail(400, {
			message: fill(nl.importRefassist.errors.too_large, { mb: MAX_REFASSIST_MB })
		});
		// Refuse a body that says it is too big before it is read at all.
		const declared = Number(event.request.headers.get('content-length'));
		if (Number.isFinite(declared) && declared > MAX_REFASSIST_BYTES + FORM_OVERHEAD_BYTES) {
			return tooLarge;
		}

		const file = (await readForm(event.request)).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { message: nl.importRefassist.errors.no_file });
		}
		if (file.size > MAX_REFASSIST_BYTES) return tooLarge;

		const bytes = new Uint8Array(await file.arrayBuffer());
		let runId: string;
		try {
			runId = createRefassistRun(runContext(event, event.locals.user.id), {
				name: file.name,
				bytes
			}).runId;
		} catch (cause) {
			if (cause instanceof RefassistUploadError) {
				return fail(400, { message: refassistUploadMessage(cause) });
			}
			throw cause;
		}
		redirect(303, toPublic(`/import/refassist/${runId}`));
	}
};
