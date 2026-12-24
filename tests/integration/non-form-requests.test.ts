import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACTION } from '../../src/lib/urls';
import { actions as loginActions } from '../../src/routes/login/+page.server';
import { actions as settingsActions } from '../../src/routes/(app)/settings/+page.server';
import { actions as setupActions } from '../../src/routes/setup/totp/+page.server';
import { setAuthContext } from '../../src/lib/server/auth/context';
import { readForm } from '../../src/lib/server/auth/schemas';
import { issueSession, resolveSession } from '../../src/lib/server/auth/session';
import { auditRows, createTestAuth, seedUser, type TestAuth } from '../helpers/auth';
import { fakeEvent, ORIGIN } from '../helpers/event';

// SvelteKit lets a text/plain POST reach a form action (an HTML form can send that encoding), and a
// scanner can send a broken multipart body. request.formData() throws a TypeError for both. The
// actions must answer 400 like for any other bad form, not fail with a 500 and a stack trace.

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth({ start: '2026-12-12T10:00:00.000Z' });
	setAuthContext(a.ctx);
});
afterEach(() => {
	setAuthContext(undefined);
	a.close();
});

const BODIES: { name: string; headers: Record<string, string>; body: string }[] = [
	{ name: 'text/plain', headers: { 'content-type': 'text/plain' }, body: 'email=a@b.c&password=x' },
	{
		name: 'multipart without a valid body',
		headers: { 'content-type': 'multipart/form-data; boundary=xyz' },
		body: 'this is not multipart'
	},
	{ name: 'no content type', headers: {}, body: '' }
];

function withBody(
	event: ReturnType<typeof fakeEvent>['event'],
	path: string,
	headers: Record<string, string>,
	body: string
) {
	const request = new Request(ORIGIN + path, {
		method: 'POST',
		headers,
		body: body === '' ? undefined : body
	});
	return Object.assign(event, { request });
}

describe('readForm', () => {
	it('returns the form when the body is one', async () => {
		const form = new FormData();
		form.append('code', '123456');
		const request = new Request(ORIGIN + '/x', { method: 'POST', body: form });
		expect((await readForm(request)).get('code')).toBe('123456');
	});

	for (const { name, headers, body } of BODIES) {
		it(`returns an empty form instead of throwing for ${name}`, async () => {
			const request = new Request(ORIGIN + '/x', {
				method: 'POST',
				headers,
				body: body === '' ? undefined : body
			});
			const form = await readForm(request);
			expect([...form.keys()]).toEqual([]);
		});
	}
});

describe('actions with a body that is not a form', () => {
	for (const { name, headers, body } of BODIES) {
		describe(name, () => {
			it('login: password step answers 400 and writes nothing', async () => {
				const { event } = fakeEvent({ method: 'POST', path: '/inloggen?/password' });
				const result = await loginActions[ACTION.password](
					withBody(event, '/inloggen?/password', headers, body) as never
				);
				expect(result).toMatchObject({ status: 400 });
				expect(auditRows(a.ctx)).toEqual([]);
			});

			it('login: second factor answers 400 and writes nothing', async () => {
				const { event } = fakeEvent({ method: 'POST', path: '/inloggen?/code' });
				const result = await loginActions[ACTION.code](
					withBody(event, '/inloggen?/code', headers, body) as never
				);
				expect(result).toMatchObject({ status: 400 });
				expect(auditRows(a.ctx)).toEqual([]);
			});

			it('setup: confirm answers 400 and writes nothing', async () => {
				const owner = await seedUser(a.ctx, { totp: false });
				const issued = issueSession(a.ctx.db, a.clock(), {
					userId: owner.user.id,
					state: 'pending',
					deviceLabel: null
				});
				const { level, user, session } = resolveSession(a.ctx, issued.token);
				expect(level).toBe('enrol');
				const { event } = fakeEvent({
					method: 'POST',
					path: '/instellen/totp?/confirm',
					sessionCookie: issued.token,
					locals: { level, user, session }
				});
				const result = await setupActions[ACTION.confirm](
					withBody(event, '/instellen/totp?/confirm', headers, body) as never
				);
				expect(result).toMatchObject({ status: 400 });
				expect(auditRows(a.ctx, 'auth.totp.enrolled')).toEqual([]);
			});

			it('settings: revoke and regenerate answer 400 and write nothing', async () => {
				const owner = await seedUser(a.ctx, { totp: true });
				const issued = issueSession(a.ctx.db, a.clock(), {
					userId: owner.user.id,
					state: 'active',
					deviceLabel: null
				});
				const { level, user, session } = resolveSession(a.ctx, issued.token);
				expect(level).toBe('full');
				for (const action of ['revoke', 'regenerate'] as const) {
					const { event } = fakeEvent({
						method: 'POST',
						path: `/instellingen?/${action}`,
						sessionCookie: issued.token,
						locals: { level, user, session }
					});
					const result = await settingsActions[ACTION[action]](
						withBody(event, `/instellingen?/${action}`, headers, body) as never
					);
					expect(result, action).toMatchObject({ status: 400 });
				}
				expect(auditRows(a.ctx, 'auth.session.revoked')).toEqual([]);
				expect(auditRows(a.ctx, 'auth.recovery_codes.regenerated')).toEqual([]);
			});
		});
	}
});
