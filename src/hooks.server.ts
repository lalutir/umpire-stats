import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit';
import { bodySizeLimit, createHandle } from '$lib/server/auth/handle';
import { getAuthContext, setAuthContext, startApp } from '$lib/server/auth/context';
import { startBackups } from '$lib/server/backup';
import { handleServerError } from '$lib/server/errors';
import { sweepExportLeftovers } from '$lib/server/export/export';

// Runs once when the server starts, not during `vite build`. A throw (missing APP_SECRET, a failing
// migration) stops the server instead of serving without auth.
export const init: ServerInit = async () => {
	const context = await startApp(env, { production: !dev });
	setAuthContext(context);
	// daily database snapshots; see docs/decisions/0011-deployment-like-fiesta.md
	startBackups(context.db.$client, env);
	// a crash during an export may have left a copy of the database behind
	sweepExportLeftovers(context.db.$client.name);
};

// Default deny for every request; see src/lib/server/auth/handle.ts and
// docs/decisions/0004-public-routes.md.
export const handle: Handle = createHandle(getAuthContext, {
	dev,
	bodyLimit: dev ? undefined : bodySizeLimit(env.BODY_SIZE_LIMIT)
});

// Unexpected errors: a Dutch message for the browser, no message or query data in the log.
export const handleError: HandleServerError = handleServerError;
