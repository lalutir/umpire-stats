import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handle, handleError, init } from '../../src/hooks.server';

// The hook file is only wiring: the behaviour lives in src/lib/server/auth/ and is tested in
// tests/integration/handle.test.ts, start-app.test.ts and the e2e suite. This test keeps the file
// small and free of side effects, so nothing can sneak a second code path around the guard.
describe('src/hooks.server.ts', () => {
	const source = readFileSync(resolve(import.meta.dirname, '../../src/hooks.server.ts'), 'utf8');

	it('exports the guard, the startup hook and the error handler, and nothing else', () => {
		expect(typeof handle).toBe('function');
		expect(typeof init).toBe('function');
		expect(typeof handleError).toBe('function');
		const exported = [...source.matchAll(/^export (?:const|function|async function) (\w+)/gm)].map(
			(match) => match[1]
		);
		expect(exported.sort()).toEqual(['handle', 'handleError', 'init']);
	});

	it('only imports the guard factory and the startup helpers from the auth code', () => {
		const authImports = [...source.matchAll(/from '(\$lib\/server\/auth\/[\w-]+)'/g)].map(
			(match) => match[1]
		);
		expect(authImports.sort()).toEqual(['$lib/server/auth/context', '$lib/server/auth/handle']);
		expect(source).toMatch(/import \{[^}]*\bcreateHandle \} from/);
		expect(source).toMatch(/import \{[^}]*\bstartApp\b[^}]*\} from/);
	});

	it('builds handle with createHandle and has no side effects at import time', () => {
		expect(source).toMatch(/export const handle: Handle = createHandle\(getAuthContext, \{\s*dev,/);
		// everything that runs is inside the init function; there are no top-level calls
		const topLevel = source
			.split('\n')
			.filter((line) => /^\w/.test(line) && !/^(import|export|\/\/)/.test(line));
		expect(topLevel).toEqual([]);
	});

	it('stays short', () => {
		expect(source.split('\n').length).toBeLessThan(40);
	});
});
