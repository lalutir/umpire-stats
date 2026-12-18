import { describe, expect, it } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';

function leaves(value: unknown, path = 'nl'): [string, unknown][] {
	if (typeof value === 'object' && value !== null) {
		return Object.entries(value).flatMap(([key, child]) => leaves(child, `${path}.${key}`));
	}
	return [[path, value]];
}

describe('Dutch strings', () => {
	it('has only non-empty string values', () => {
		for (const [path, value] of leaves(nl)) {
			expect(typeof value, path).toBe('string');
			expect((value as string).trim().length, path).toBeGreaterThan(0);
		}
	});

	it('names the app', () => {
		expect(nl.app.name).toBe('KNHB Statistieken');
	});

	it('states that the project is unofficial and not affiliated with the KNHB', () => {
		expect(nl.app.tagline).toMatch(/onofficieel/i);
		expect(nl.app.tagline).toMatch(/niet verbonden/i);
		expect(nl.app.tagline).toContain('KNHB');
	});
});
