import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Narrow source guard, deliberately brittle on purpose: the placeholder worker must not cache
// anything yet. The behavioural proof is tests/e2e/smoke.spec.ts (caches.keys() is empty).
const source = readFileSync(resolve(import.meta.dirname, '../../src/service-worker.ts'), 'utf8');

describe('src/service-worker.ts (placeholder)', () => {
	it('takes control on install and activate', () => {
		expect(source).toMatch(/addEventListener\('install'/);
		expect(source).toMatch(/addEventListener\('activate'/);
	});

	it('does not cache, intercept fetches or use workbox', () => {
		const code = source
			.split('\n')
			.filter((line) => !line.trim().startsWith('//'))
			.join('\n');
		expect(code).not.toMatch(/\bcaches\./);
		expect(code).not.toMatch(/addEventListener\('fetch'/);
		expect(code).not.toMatch(/workbox/i);
		expect(code).not.toMatch(/precache/i);
	});
});
