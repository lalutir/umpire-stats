import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from '../../src/routes/(app)/+page.svelte';
import { nl } from '../../src/lib/i18n/nl';

// Server-side render of the placeholder home page: every visible string must come from nl.ts.
describe('home page (placeholder)', () => {
	const { body, head } = render(Page, { props: { data: { points: [] } as never } });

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

	it('shows no list at all without open development points', () => {
		expect(body).not.toMatch(/<(form|input|table|ul|ol)\b/);
	});

	it('lists the open development points, escaped, with their status and a link', () => {
		const points = [{ id: 'abc', text: 'Sneller <fluiten>', status: 'in_progress' }];
		const { body } = render(Page, { props: { data: { points } as never } });
		expect(body).toContain(nl.home.points);
		expect(body).toContain(nl.feedback.statuses.in_progress);
		expect(body).toContain('Sneller &lt;fluiten>');
		expect(body).toContain('href="/feedback/abc"');
	});
});
