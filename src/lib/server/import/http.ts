// What the import routes share: the logged-in check and the run context built from a request.

import type { RequestEvent } from '@sveltejs/kit';
import { hashIp } from '../auth/audit';
import { clientInfo } from '../auth/client-info';
import { getAuthContext } from '../auth/context';
import type { RunContext } from './runs';
import { attachmentsDir } from './storage';

/** True for a fully logged-in owner. The hook already refuses everyone else; this is the second check. */
export function isOwner(locals: App.Locals): locals is App.Locals & {
	level: 'full';
	user: NonNullable<App.Locals['user']>;
} {
	return locals.level === 'full' && !!locals.user;
}

export function runContext(
	event: Pick<RequestEvent, 'getClientAddress' | 'request'>,
	userId: string
): RunContext {
	const ctx = getAuthContext();
	return {
		db: ctx.db,
		now: ctx.now,
		userId,
		attachmentsDir: attachmentsDir(),
		ipHash: hashIp(ctx.config, clientInfo(event).ip)
	};
}
