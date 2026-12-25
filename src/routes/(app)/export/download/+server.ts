// The full export as a download. POST only: it writes an audit row, and a link or a prefetch must
// not start it.

import { redirect } from '@sveltejs/kit';
import { nl } from '$lib/i18n/nl';
import { AUDIT_ACTIONS, hashIp, writeAudit } from '$lib/server/auth/audit';
import { clientInfo } from '$lib/server/auth/client-info';
import { getAuthContext } from '$lib/server/auth/context';
import { methodNotAllowed, refusal } from '$lib/server/auth/handle';
import { describeError } from '$lib/server/errors';
import { createExport, type Export } from '$lib/server/export/export';
import { attachmentsDir } from '$lib/server/import/storage';
import { toPublic } from '$lib/urls';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => {
	const { level, user } = event.locals;
	if (level !== 'full' || !user) return refusal(401, nl.error.responses.unauthorized);
	const ctx = getAuthContext();
	const now = ctx.now();
	// recorded first, so the export itself shows that it was taken
	writeAudit(ctx.db, now, {
		action: AUDIT_ACTIONS.dataExport,
		userId: user.id,
		ipHash: hashIp(ctx.config, clientInfo(event).ip)
	});
	let prepared: Export;
	try {
		prepared = createExport(ctx.db.$client, { attachmentsDir: attachmentsDir(), now });
	} catch (error) {
		// a native form post: back to the page, which says it in Dutch
		console.error('Export failed', describeError(error));
		redirect(303, toPublic('/export?failed=1'));
	}
	const { filename, stream } = prepared;
	return new Response(stream, {
		headers: {
			'content-type': 'application/zip',
			'content-disposition': `attachment; filename="${filename}"`,
			'cache-control': 'no-store'
		}
	});
};

export const fallback: RequestHandler = () => methodNotAllowed('POST');
