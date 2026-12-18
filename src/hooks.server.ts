import type { Handle } from '@sveltejs/kit';

// Placeholder. The auth step replaces this with the session check for every request, with an
// allow-list for /login, /healthz, the manifest, icons and the service worker (see
// docs/decisions/0004-public-routes.md). Enforcing nothing here is deliberate: there is no
// /login page to redirect to yet.
export const handle: Handle = ({ event, resolve }) => resolve(event);
