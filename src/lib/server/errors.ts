// What the server writes to its log about an error, and what the browser gets to see of one.
// Messages stay out of both: a failed query carries its SQL and the bound values (partner names,
// grades) in its message, its cause and therefore also in its stack.

import type { HandleServerError } from '@sveltejs/kit';
import { nl } from '../i18n/nl';

export interface ErrorDescription {
	name: string;
	/** A driver or system code, such as SQLITE_CONSTRAINT_CHECK or ENOENT. */
	code?: string;
	/** Stack frames only. */
	stack?: string;
}

const CODE = /^[A-Z0-9_]+$/;

function codeOf(value: unknown): string | undefined {
	const code = (value as { code?: unknown } | null | undefined)?.code;
	return typeof code === 'string' && CODE.test(code) ? code : undefined;
}

/**
 * The frames that follow the message in the stack. A multi-line bound value can look like a frame,
 * so the message is cut out first; if it cannot be found, there is no telling and nothing is kept.
 */
function framesOf({ stack, message }: Error): string | undefined {
	if (!stack) return undefined;
	const start = stack.indexOf(message);
	if (start < 0) return undefined;
	const frames = stack
		.slice(start + message.length)
		.split('\n')
		.filter((line) => /^\s+at /.test(line));
	return frames.length > 0 ? frames.join('\n') : undefined;
}

export function describeError(error: unknown): ErrorDescription {
	if (!(error instanceof Error)) return { name: typeof error };
	const description: ErrorDescription = { name: error.constructor.name };
	const code = codeOf(error) ?? codeOf(error.cause);
	if (code) description.code = code;
	const stack = framesOf(error);
	if (stack) description.stack = stack;
	return description;
}

/** SvelteKit's handleError. The URL is left out of the log: a search text is part of it. */
export const handleServerError: HandleServerError = ({ error, event, status }) => {
	// an unknown address is not a fault of the app
	if (status === 404) return { message: nl.error.notFound.title };
	console.error('Request failed', { status, route: event.route.id, ...describeError(error) });
	return { message: nl.error.generic.title };
};
