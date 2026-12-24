import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';
import { describeError, handleServerError } from '../../src/lib/server/errors';

const MARKER = 'Verzonnen Collega';
// a bound value over several lines, one of them shaped like a stack frame
const VALUE = `${MARKER}\n    at ${MARKER} (note.ts:1:1)`;

function queryError() {
	const cause = Object.assign(new Error(`CHECK constraint failed: ${MARKER}`), {
		code: 'SQLITE_CONSTRAINT_CHECK'
	});
	return new DrizzleQueryError('insert into person values (?)', [VALUE], cause);
}

const written = (spy: ReturnType<typeof vi.spyOn>) => JSON.stringify(spy.mock.calls);

afterEach(() => vi.restoreAllMocks());

describe('describeError', () => {
	it('keeps the class, the driver code and the frames, never a message or a value', () => {
		const description = describeError(queryError());
		expect(description.name).toBe('DrizzleQueryError');
		expect(description.code).toBe('SQLITE_CONSTRAINT_CHECK');
		expect(description.stack).toMatch(/^\s+at /);
		const text = JSON.stringify(description);
		expect(text).not.toContain(MARKER);
		expect(text).not.toContain('insert into');
	});

	it('keeps no stack when the message cannot be found in it', () => {
		const error = queryError();
		expect(error.stack).toContain(MARKER); // formatted once, with the first message
		error.message = 'changed afterwards';
		expect(describeError(error).stack).toBeUndefined();
		expect(JSON.stringify(describeError(error))).not.toContain(MARKER);
	});

	it('keeps a code only when it looks like one, and nothing of a thrown string', () => {
		expect(describeError(Object.assign(new Error('x'), { code: MARKER })).code).toBeUndefined();
		expect(describeError(MARKER)).toEqual({ name: 'string' });
	});
});

describe('handleServerError', () => {
	const event = {
		route: { id: '/(app)/stats/[view]' },
		url: new URL(`https://knhb.example.test/stats/feedback?q=${encodeURIComponent(MARKER)}`)
	} as never;

	it('logs status, route and description, and answers in Dutch', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const answer = await handleServerError({
			error: queryError(),
			event,
			status: 500,
			message: 'Internal Error'
		});
		expect(answer).toEqual({ message: nl.error.generic.title });
		expect(log).toHaveBeenCalledTimes(1);
		expect(written(log)).toContain('/(app)/stats/[view]');
		expect(written(log)).not.toContain('Verzonnen');
		expect(written(log)).not.toContain('?q=');
	});

	it('does not log an unknown address', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const answer = await handleServerError({
			error: new Error(MARKER),
			event,
			status: 404,
			message: 'Not Found'
		});
		expect(answer).toEqual({ message: nl.error.notFound.title });
		expect(log).not.toHaveBeenCalled();
	});
});

const root = resolve(import.meta.dirname, '../..');
const sources = (dir: string) =>
	readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
		.filter((file) => /\.(ts|svelte)$/.test(file))
		.map((file) => ({ file: join(dir, file), text: readFileSync(join(root, dir, file), 'utf8') }));

describe('server logging', () => {
	it('never hands a raw error object to the console', () => {
		const server = [...sources('src/lib/server'), ...sources('src/routes')].filter(
			({ file }) => !file.endsWith('.svelte')
		);
		const calls = server.flatMap(({ file, text }) =>
			[...text.matchAll(/console\.\w+\(.*\b(error|err|cause)\b\s*\)+;/g)]
				.filter((match) => !/describeError\(\w+\)\);$/.test(match[0]))
				.map((match) => `${file}: ${match[0]}`)
		);
		expect(calls).toEqual([]);
	});
});

// docs/SECURITY.md calls the open SvelteKit advisories unreachable because these are not used.
describe('SvelteKit features with open advisories', () => {
	it('are not used: remote functions, prerendering, enhanced forms', () => {
		const all = [...sources('src'), { file: 'svelte.config.js', text: '' }];
		all.at(-1)!.text = readFileSync(join(root, 'svelte.config.js'), 'utf8');
		for (const { file, text } of all) {
			expect(file, file).not.toMatch(/\.remote\.[jt]s$/);
			expect(text, file).not.toMatch(/remoteFunctions|export const prerender|use:enhance/);
		}
	});
});
