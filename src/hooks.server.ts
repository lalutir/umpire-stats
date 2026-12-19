import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import type { Handle, ServerInit } from '@sveltejs/kit';
import { createHandle } from '$lib/server/auth/handle';
import { getAuthContext, setAuthContext, startApp } from '$lib/server/auth/context';

// Runs once when the server starts, not during `vite build`. A throw (missing APP_SECRET, a failing
// migration) stops the server instead of serving without auth.
export const init: ServerInit = async () => {
	setAuthContext(await startApp(env, { production: !dev }));
};

// Default deny for every request; see src/lib/server/auth/handle.ts and
// docs/decisions/0004-public-routes.md.
export const handle: Handle = createHandle(getAuthContext);
