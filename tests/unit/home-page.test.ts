import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from '../../src/routes/(app)/+page.svelte';
import { nl } from '../../src/lib/i18n/nl';

// Server-side render of the placeholder home page: every visible string must come from nl.ts.
describe('home page (placeholder)', () => {
	const { body, head } = render(Page);

	it('shows the Dutch heading, status, intro and the unofficial notice', () => {
		expect(body).toContain(`<h1>${nl.home.heading}</h1>`);
		expect(body).toContain(nl.home.status);
		expect(body).toContain(nl.home.intro);
		expect(body).toContain(nl.app.tagline);
	});

	it('has exactly one h1 inside a main landmark', () => {
		expect(body.match(/<h1\b/g)).toHaveLength(1);
		expect(body).toMatch(/<main[\s>]/);
	});

	it('sets the document title to the app name', () => {
		expect(head).toContain(`<title>${nl.app.name}</title>`);
	});

	it('shows no database or user data (static text only)', () => {
		expect(body).not.toMatch(/<(form|input|table|ul|ol)\b/);
	});
});
