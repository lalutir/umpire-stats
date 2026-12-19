import type { SessionInfo, SessionLevel, SessionUser } from '$lib/server/auth/session';

// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** What the session cookie allows (set by the guard in hooks.server.ts). */
			level: SessionLevel;
			user: SessionUser | null;
			session: SessionInfo | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
