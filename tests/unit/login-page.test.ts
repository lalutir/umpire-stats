import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from '../../src/routes/login/+page.svelte';
import { nl } from '../../src/lib/i18n/nl';

// Which fields the login page marks as in error. The browser side (accessible descriptions, axe)
// is in tests/e2e/a11y.spec.ts.
describe('login page field errors', () => {
	const body = (step: 'password' | 'second_factor', message?: string) =>
		render(Page, {
			props: {
				data: { step, redirectTo: '/' },
				form: message ? { step, message } : null
			} as never
		}).body;

	it('marks no field before anything was submitted', () => {
		for (const step of ['password', 'second_factor'] as const) {
			expect(body(step)).not.toContain('aria-invalid');
		}
	});

	it('ties a refused attempt to the fields', () => {
		const password = body('password', nl.login.failed);
		expect(password.match(/aria-invalid="true"/g)).toHaveLength(2);
		expect(password).toContain('id="login-error"');
		expect(password.match(/aria-describedby="login-error"/g)).toHaveLength(2);
	});

	it('does not blame the fields for an expired attempt', () => {
		const expired = body('password', nl.login.secondFactor.expired);
		expect(expired).toContain(nl.login.secondFactor.expired);
		expect(expired).not.toContain('aria-invalid');
		expect(expired).not.toContain('aria-describedby="login-error"');
	});
});
