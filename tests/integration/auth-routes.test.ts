import { isActionFailure, isRedirect, type RequestEvent } from '@sveltejs/kit';
import { ACTION } from '../../src/lib/urls';
import { afterEach, beforeEach, describe, expect, it, type Mock } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';
import { setAuthContext } from '../../src/lib/server/auth/context';
import { AUDIT_ACTIONS } from '../../src/lib/server/auth/audit';
import { passwordStep } from '../../src/lib/server/auth/login';
import { beginEnrolment } from '../../src/lib/server/auth/enrolment';
import { resolveSession } from '../../src/lib/server/auth/session';
import { totpCode } from '../../src/lib/server/auth/totp';
import { load as appLayoutLoad } from '../../src/routes/(app)/+layout.server';
import { actions as loginActions, load as loginLoad } from '../../src/routes/login/+page.server';
import * as logoutRoute from '../../src/routes/logout/+server';
import {
	actions as setupActions,
	load as setupLoad
} from '../../src/routes/setup/totp/+page.server';
import {
	auditRows,
	client,
	createTestAuth,
	currentCode,
	DEFAULT_PASSWORD,
	levelOf,
	seedUser,
	type TestAuth
} from '../helpers/auth';
import { fakeEvent, type FakeEventOptions } from '../helpers/event';

// The route files are thin wrappers around the flows in src/lib/server/auth, and the flows are
// tested one by one. These tests drive the wrappers themselves, the way SvelteKit calls them, for
// what only they decide: which cookie is written (name, flags, lifetime), where a person is sent
// afterwards (open redirects), which status and message a refusal gets, and what the response of a
// state-changing request contains.

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth({ start: '2026-12-12T10:00:00.000Z' });
	setAuthContext(a.ctx);
});
afterEach(() => {
	setAuthContext(undefined);
	a.close();
});

const SESSION_COOKIE = '__Host-session';
const DAY_SECONDS = 24 * 60 * 60;

/** The fake request event; its cookie jar records every write. */
type RouteEvent = RequestEvent;

function routeEvent(options: FakeEventOptions = {}): RouteEvent {
	return fakeEvent(options).event;
}

/** Runs a route function and reports either its value or the redirect it threw. */
async function outcome<T>(
	run: () => T | Promise<T>
): Promise<{ value?: Awaited<T>; redirect?: { status: number; location: string } }> {
	try {
		return { value: await run() };
	} catch (error) {
		if (isRedirect(error)) return { redirect: { status: error.status, location: error.location } };
		throw error;
	}
}

function post(path: string, options: FakeEventOptions = {}): RouteEvent {
	return routeEvent({ method: 'POST', path, ...options });
}

/** The locals the guard would have set for this token. */
function localsFor(token: string): FakeEventOptions['locals'] {
	const { level, user, session } = resolveSession(a.ctx, token);
	return { level, user, session };
}

/** Password step through the flow function: the pending token for this account. */
async function pendingFor(email: string): Promise<string> {
	const result = await passwordStep(a.ctx, {
		email,
		password: DEFAULT_PASSWORD,
		presentedToken: undefined,
		client: client()
	});
	if (!result.ok) throw new Error('password step failed');
	return result.session.token;
}

/** What the browser is told about the session cookie in this request. */
function cookieWrites(event: RouteEvent) {
	const set = event.cookies.set as unknown as Mock<(...args: unknown[]) => void>;
	return set.mock.calls.map(([name, value, options]) => ({
		name: name as string,
		value: value as string,
		options: options as Record<string, unknown>
	}));
}

const SAFE_FLAGS = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' };

const HOSTILE_TARGETS = [
	'//evil.example',
	'///evil.example/x',
	'https://evil.example/',
	'http:evil.example',
	'/\\evil.example',
	'\\\\evil.example',
	'javascript:alert(1)',
	' //evil.example',
	'/ok\r\nSet-Cookie: x=1',
	'/inloggen',
	'/uitloggen'
];

describe('POST /login?/password', () => {
	it('sets one fixed __Host- cookie for the pending session and sends the person to the code step', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const event = post('/inloggen?/password', { form: { email, password: DEFAULT_PASSWORD } });

		const { redirect } = await outcome(() => loginActions[ACTION.password](event as never));

		expect(redirect).toEqual({ status: 303, location: '/inloggen' });
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0].name).toBe(SESSION_COOKIE);
		expect(writes[0].value).toMatch(/^[A-Za-z0-9_-]{43}$/);
		// a password-only session lives 15 minutes, in the browser as well as in the database
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 15 * 60 });
		expect(writes[0].options).not.toHaveProperty('domain');
		expect(levelOf(a.ctx, writes[0].value)).toBe('pending');
	});

	it('keeps a safe way back through the code step', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const event = post('/inloggen?/password', {
			form: { email, password: DEFAULT_PASSWORD, redirectTo: '/instellingen?tab=1' }
		});
		const { redirect } = await outcome(() => loginActions[ACTION.password](event as never));
		expect(redirect).toEqual({
			status: 303,
			location: '/inloggen?verder=%2Finstellingen%3Ftab%3D1'
		});
	});

	it.each(HOSTILE_TARGETS)('never redirects to the target %j', async (target) => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const event = post('/inloggen?/password', {
			form: { email, password: DEFAULT_PASSWORD, redirectTo: target }
		});
		const { redirect } = await outcome(() => loginActions[ACTION.password](event as never));
		expect(redirect).toEqual({ status: 303, location: '/inloggen' });
	});

	it('sends a user without TOTP to the forced setup page, with an enrol-level session', async () => {
		const { email } = await seedUser(a.ctx);
		const event = post('/inloggen?/password', { form: { email, password: DEFAULT_PASSWORD } });
		const { redirect } = await outcome(() => loginActions[ACTION.password](event as never));
		expect(redirect).toEqual({ status: 303, location: '/instellen/totp' });
		const [write] = cookieWrites(event);
		expect(levelOf(a.ctx, write.value)).toBe('enrol');
	});

	it('uses no request value for the cookie name, path, domain or lifetime', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const event = post(
			'/inloggen?/password&name=evil&domain=evil.example&path=/evil&maxAge=99999999',
			{
				form: { email, password: DEFAULT_PASSWORD },
				headers: {
					'x-forwarded-host': 'evil.example',
					'x-forwarded-proto': 'http',
					'x-forwarded-prefix': '/evil',
					origin: 'https://evil.example',
					referer: 'https://evil.example/login?domain=evil.example',
					cookie: 'domain=evil.example; path=/evil'
				}
			}
		);
		await outcome(() => loginActions[ACTION.password](event as never));
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0].name).toBe(SESSION_COOKIE);
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 15 * 60 });
	});

	it('does not adopt a token the client presents: the new cookie differs and the old one dies', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const planted = await pendingFor(email);
		expect(levelOf(a.ctx, planted)).toBe('pending');

		const event = post('/inloggen?/password', {
			form: { email, password: DEFAULT_PASSWORD },
			sessionCookie: planted
		});
		await outcome(() => loginActions[ACTION.password](event as never));

		const [write] = cookieWrites(event);
		expect(write.value).not.toBe(planted);
		expect(levelOf(a.ctx, planted)).toBe('anonymous');
		expect(levelOf(a.ctx, write.value)).toBe('pending');
	});

	it('answers an unknown email, a wrong password and a locked account with one status and message, and no cookie', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const attempt = async (address: string, password: string) => {
			const event = post('/inloggen?/password', { form: { email: address, password } });
			const result = await loginActions[ACTION.password](event as never);
			expect(cookieWrites(event), address).toEqual([]);
			expect(isActionFailure(result)).toBe(true);
			const failure = result as { status: number; data: { message: string; step: string } };
			return { status: failure.status, message: failure.data.message, step: failure.data.step };
		};

		const unknown = await attempt('nobody@example.test', DEFAULT_PASSWORD);
		const wrong = await attempt(email, 'not-the-right-password-1');
		for (let i = 0; i < 4; i += 1) await attempt(email, 'not-the-right-password-1');
		const locked = await attempt(email, DEFAULT_PASSWORD);

		expect(unknown).toEqual({ status: 401, message: nl.login.failed, step: 'password' });
		expect(wrong).toEqual(unknown);
		expect(locked).toEqual(unknown);
	});

	it('answers 400 and writes nothing when a field is missing', async () => {
		const event = post('/inloggen?/password', { form: { email: 'a@b.example' } });
		const result = await loginActions[ACTION.password](event as never);
		expect(result).toMatchObject({ status: 400, data: { message: nl.login.missingFields } });
		expect(cookieWrites(event)).toEqual([]);
		expect(auditRows(a.ctx)).toEqual([]);
	});

	it('refuses a form with an over-long redirectTo instead of redirecting anywhere', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const event = post('/inloggen?/password', {
			form: { email, password: DEFAULT_PASSWORD, redirectTo: '/' + 'x'.repeat(600) }
		});
		const { redirect, value } = await outcome(() => loginActions[ACTION.password](event as never));
		expect(redirect).toBeUndefined();
		expect(value).toMatchObject({ status: 400 });
		expect(cookieWrites(event)).toEqual([]);
		expect(auditRows(a.ctx, AUDIT_ACTIONS.passwordOk)).toEqual([]);
	});
});

describe('POST /login?/code', () => {
	it('swaps the pending cookie for a 90 day session, and the pending token stops working', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const event = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock) },
			sessionCookie: pending
		});

		const { redirect } = await outcome(() => loginActions[ACTION.code](event as never));

		expect(redirect).toEqual({ status: 303, location: '/' });
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0].name).toBe(SESSION_COOKIE);
		expect(writes[0].value).not.toBe(pending);
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 90 * DAY_SECONDS });
		expect(levelOf(a.ctx, pending)).toBe('anonymous');
		expect(levelOf(a.ctx, writes[0].value)).toBe('full');
		expect(auditRows(a.ctx, AUDIT_ACTIONS.loginSuccess)).toHaveLength(1);
	});

	it('goes back to the page that was asked for, but only a page of this site', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });

		const asked = await pendingFor(email);
		a.clock.advance(30_000);
		const good = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock), redirectTo: '/instellingen' },
			sessionCookie: asked
		});
		expect((await outcome(() => loginActions[ACTION.code](good as never))).redirect).toEqual({
			status: 303,
			location: '/instellingen'
		});

		for (const target of HOSTILE_TARGETS) {
			a.clock.advance(60_000);
			const pending = await pendingFor(email);
			const event = post('/inloggen?/code', {
				form: { code: currentCode(secret!, a.clock), redirectTo: target },
				sessionCookie: pending
			});
			const { redirect } = await outcome(() => loginActions[ACTION.code](event as never));
			expect(redirect, target).toEqual({ status: 303, location: '/' });
		}
	});

	it('refuses a wrong code with one message, keeps the pending session and writes no cookie', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const wrong = String((Number(currentCode(secret!, a.clock)) + 1) % 1_000_000).padStart(6, '0');
		const event = post('/inloggen?/code', { form: { code: wrong }, sessionCookie: pending });

		const result = await loginActions[ACTION.code](event as never);

		expect(result).toMatchObject({
			status: 401,
			data: { step: 'second_factor', message: nl.login.secondFactor.failed }
		});
		expect(cookieWrites(event)).toEqual([]);
		expect(levelOf(a.ctx, pending)).toBe('pending');
		expect(auditRows(a.ctx, AUDIT_ACTIONS.secondFactorFailed)).toHaveLength(1);
	});

	it('refuses the same code a second time (replay) from the route as well', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const code = currentCode(secret!, a.clock);
		const first = post('/inloggen?/code', {
			form: { code },
			sessionCookie: await pendingFor(email)
		});
		expect((await outcome(() => loginActions[ACTION.code](first as never))).redirect?.status).toBe(
			303
		);

		const second = post('/inloggen?/code', {
			form: { code },
			sessionCookie: await pendingFor(email)
		});
		const result = await loginActions[ACTION.code](second as never);
		expect(result).toMatchObject({ status: 401 });
		expect(cookieWrites(second)).toEqual([]);
	});

	it('starts over, with the cookie cleared, when the pending session is gone', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		a.clock.advance(16 * 60_000); // pending sessions live 15 minutes
		const event = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock) },
			sessionCookie: pending
		});

		const result = await loginActions[ACTION.code](event as never);

		expect(result).toMatchObject({
			status: 401,
			data: { step: 'password', message: nl.login.secondFactor.expired }
		});
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({ name: SESSION_COOKIE, value: '' });
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 0 });
	});

	it('does nothing for a visitor without any session', async () => {
		const { secret } = await seedUser(a.ctx, { totp: true });
		const event = post('/inloggen?/code', { form: { code: currentCode(secret!, a.clock) } });
		const result = await loginActions[ACTION.code](event as never);
		expect(result).toMatchObject({ status: 401, data: { step: 'password' } });
		expect(auditRows(a.ctx, AUDIT_ACTIONS.loginSuccess)).toEqual([]);
	});

	it('refuses a form with an over-long redirectTo and keeps the pending session', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const event = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock), redirectTo: '/' + 'x'.repeat(600) },
			sessionCookie: pending
		});
		const { redirect, value } = await outcome(() => loginActions[ACTION.code](event as never));
		expect(redirect).toBeUndefined();
		expect(value).toMatchObject({ status: 400 });
		expect(cookieWrites(event)).toEqual([]);
		expect(levelOf(a.ctx, pending)).toBe('pending');
	});
});

describe('GET /login (load)', () => {
	it('shows the password step to a visitor and touches no cookie', async () => {
		const event = routeEvent({ path: '/inloggen' });
		const { value } = await outcome(() => loginLoad(event as never));
		expect(value).toEqual({ step: 'password', redirectTo: '/' });
		expect(cookieWrites(event)).toEqual([]);
	});

	it('removes a stale cookie (expired, revoked or unknown) instead of keeping it', async () => {
		const event = routeEvent({ path: '/inloggen', sessionCookie: 'x'.repeat(43) });
		await outcome(() => loginLoad(event as never));
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({ name: SESSION_COOKIE, value: '' });
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 0 });
	});

	it('only echoes a safe redirect target into the form', async () => {
		for (const target of HOSTILE_TARGETS) {
			const event = routeEvent({
				path: `/inloggen?verder=${encodeURIComponent(target)}`
			});
			const { value } = await outcome(() => loginLoad(event as never));
			expect(value, target).toEqual({ step: 'password', redirectTo: '/' });
		}
		const long = routeEvent({
			path: '/inloggen?verder=' + encodeURIComponent('/' + 'x'.repeat(600))
		});
		expect((await outcome(() => loginLoad(long as never))).value).toEqual({
			step: 'password',
			redirectTo: '/'
		});
		const ok = routeEvent({ path: '/inloggen?verder=%2Finstellingen' });
		expect((await outcome(() => loginLoad(ok as never))).value).toEqual({
			step: 'password',
			redirectTo: '/instellingen'
		});
	});

	it('asks a half-logged-in person for the code, not the password again', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const token = await pendingFor(email);
		const event = routeEvent({ path: '/inloggen', sessionCookie: token, locals: localsFor(token) });
		const { value } = await outcome(() => loginLoad(event as never));
		expect(value).toEqual({ step: 'second_factor', redirectTo: '/' });
	});

	it('sends a person who is already in to the app, never to a foreign page', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const code = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock) },
			sessionCookie: pending
		});
		await outcome(() => loginActions[ACTION.code](code as never));
		const full = cookieWrites(code)[0].value;

		for (const [target, expected] of [
			['/instellingen', '/instellingen'],
			['//evil.example', '/']
		]) {
			const event = routeEvent({
				path: `/inloggen?verder=${encodeURIComponent(target)}`,
				sessionCookie: full,
				locals: localsFor(full)
			});
			const { redirect } = await outcome(() => loginLoad(event as never));
			expect(redirect, target).toEqual({ status: 303, location: expected });
		}
	});

	it('sends a person without TOTP to the setup page', async () => {
		const { email } = await seedUser(a.ctx);
		const token = await pendingFor(email);
		const event = routeEvent({ path: '/inloggen', sessionCookie: token, locals: localsFor(token) });
		expect((await outcome(() => loginLoad(event as never))).redirect).toEqual({
			status: 303,
			location: '/instellen/totp'
		});
	});
});

describe('POST /logout', () => {
	it('exports a POST handler and a 405 for the rest', () => {
		expect(Object.keys(logoutRoute)).toEqual(['POST', 'fallback']);
	});

	it('refuses another method in Dutch', async () => {
		const response = await logoutRoute.fallback!({} as never);
		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('POST');
		expect(await response.text()).toBe(nl.error.responses.methodNotAllowed);
	});

	it('revokes the session, clears the cookie, audits once and goes to /login', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const code = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock) },
			sessionCookie: await pendingFor(email)
		});
		await outcome(() => loginActions[ACTION.code](code as never));
		const token = cookieWrites(code)[0].value;
		expect(levelOf(a.ctx, token)).toBe('full');

		const event = post('/uitloggen', { sessionCookie: token, locals: localsFor(token) });
		const { redirect } = await outcome(() => logoutRoute.POST(event as never));

		expect(redirect).toEqual({ status: 303, location: '/inloggen' });
		expect(levelOf(a.ctx, token)).toBe('anonymous');
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({ name: SESSION_COOKIE, value: '' });
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 0 });
		expect(auditRows(a.ctx, AUDIT_ACTIONS.logout)).toHaveLength(1);
	});

	it('is idempotent: without a session it still redirects, clears the cookie and audits nothing', async () => {
		const event = post('/uitloggen');
		const { redirect } = await outcome(() => logoutRoute.POST(event as never));
		expect(redirect).toEqual({ status: 303, location: '/inloggen' });
		expect(cookieWrites(event)).toHaveLength(1);
		expect(auditRows(a.ctx, AUDIT_ACTIONS.logout)).toEqual([]);
	});

	it('also ends a half-authenticated session', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const token = await pendingFor(email);
		const event = post('/uitloggen', { sessionCookie: token, locals: localsFor(token) });
		await outcome(() => logoutRoute.POST(event as never));
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});
});

describe('/instellen/totp', () => {
	async function enrolSession() {
		const seeded = await seedUser(a.ctx);
		const token = await pendingFor(seeded.email);
		return { ...seeded, token };
	}

	it('offers the secret to a person who must enrol, and nobody else', async () => {
		const { token } = await enrolSession();
		const event = routeEvent({
			path: '/instellen/totp',
			sessionCookie: token,
			locals: localsFor(token)
		});
		const { value } = await outcome(() => setupLoad(event as never));
		expect(value).toMatchObject({ offer: { secret: expect.stringMatching(/^[A-Z2-7]{32}$/) } });

		const anonymous = routeEvent({ path: '/instellen/totp' });
		expect((await outcome(() => setupLoad(anonymous as never))).redirect).toEqual({
			status: 303,
			location: '/inloggen'
		});

		const { email } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const second = routeEvent({
			path: '/instellen/totp',
			sessionCookie: pending,
			locals: localsFor(pending)
		});
		expect((await outcome(() => setupLoad(second as never))).redirect).toEqual({
			status: 303,
			location: '/inloggen'
		});
	});

	it('refuses a wrong code with one message, writes no cookie and enables nothing', async () => {
		const { token, user } = await enrolSession();
		const offer = beginEnrolment(a.ctx, localsFor(token)!.user!);
		const wrong = String(
			(Number(totpCode(offer.secret, a.clock().getTime())) + 1) % 1_000_000
		).padStart(6, '0');
		const event = post('/instellen/totp?/confirm', {
			form: { code: wrong },
			sessionCookie: token,
			locals: localsFor(token)
		});

		const result = await setupActions[ACTION.confirm](event as never);

		expect(result).toMatchObject({ status: 401, data: { message: nl.setup.failed } });
		expect(cookieWrites(event)).toEqual([]);
		expect(levelOf(a.ctx, token)).toBe('enrol');
		expect(a.t.sqlite.prepare('SELECT totp_enabled FROM user WHERE id = ?').get(user.id)).toEqual({
			totp_enabled: 0
		});
	});

	it('rotates the session when the code is right and shows the recovery codes in that response only', async () => {
		const { token } = await enrolSession();
		const locals = localsFor(token);
		const offer = beginEnrolment(a.ctx, locals!.user!);
		const event = post('/instellen/totp?/confirm', {
			form: { code: totpCode(offer.secret, a.clock().getTime()) },
			sessionCookie: token,
			locals
		});

		const result = (await setupActions[ACTION.confirm](event as never)) as {
			recoveryCodes: string[];
		};

		expect(result.recoveryCodes).toHaveLength(10);
		const writes = cookieWrites(event);
		expect(writes).toHaveLength(1);
		expect(writes[0].name).toBe(SESSION_COOKIE);
		expect(writes[0].value).not.toBe(token);
		expect(writes[0].options).toEqual({ ...SAFE_FLAGS, maxAge: 90 * DAY_SECONDS });
		expect(levelOf(a.ctx, token)).toBe('anonymous');
		expect(levelOf(a.ctx, writes[0].value)).toBe('full');

		// The page load that renders this very response has no secret to offer any more ...
		const stale = routeEvent({ path: '/instellen/totp', sessionCookie: token, locals });
		const after = await outcome(() => setupLoad(stale as never));
		expect(after.value).toEqual({ offer: null });
		// ... and a later visit by the now fully logged in person is sent to the app.
		const fresh = writes[0].value;
		const later = routeEvent({
			path: '/instellen/totp',
			sessionCookie: fresh,
			locals: localsFor(fresh)
		});
		expect((await outcome(() => setupLoad(later as never))).redirect).toEqual({
			status: 303,
			location: '/'
		});
		// The plaintext codes are nowhere in the database.
		const dump = JSON.stringify(a.t.sqlite.prepare('SELECT * FROM recovery_code').all());
		for (const code of result.recoveryCodes) expect(dump).not.toContain(code.replace('-', ''));
	});

	it('does not let an anonymous or half-logged-in person confirm anything', async () => {
		const event = post('/instellen/totp?/confirm', { form: { code: '123456' } });
		expect((await outcome(() => setupActions[ACTION.confirm](event as never))).redirect).toEqual({
			status: 303,
			location: '/inloggen'
		});
		expect(auditRows(a.ctx, AUDIT_ACTIONS.totpEnrolled)).toEqual([]);
	});
});

describe('the app layout (second line of defence behind the guard)', () => {
	it('renders only for a full session', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const code = post('/inloggen?/code', {
			form: { code: currentCode(secret!, a.clock) },
			sessionCookie: pending
		});
		await outcome(() => loginActions[ACTION.code](code as never));
		const full = cookieWrites(code)[0].value;

		const ok = routeEvent({ path: '/instellingen', locals: localsFor(full) });
		expect((await outcome(() => appLayoutLoad(ok as never))).value).toEqual({
			email,
			userId: expect.any(String)
		});
	});

	it('sends everyone else to /login, remembering the page, or to the setup page', async () => {
		const anonymous = routeEvent({ path: '/instellingen?tab=1' });
		expect((await outcome(() => appLayoutLoad(anonymous as never))).redirect).toEqual({
			status: 303,
			location: '/inloggen?verder=%2Finstellingen%3Ftab%3D1'
		});

		const { email } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const half = routeEvent({ path: '/instellingen', locals: localsFor(pending) });
		expect((await outcome(() => appLayoutLoad(half as never))).redirect).toEqual({
			status: 303,
			location: '/inloggen?verder=%2Finstellingen'
		});

		const fresh = await seedUser(a.ctx);
		const enrol = await pendingFor(fresh.email);
		const needsSetup = routeEvent({ path: '/instellingen', locals: localsFor(enrol) });
		expect((await outcome(() => appLayoutLoad(needsSetup as never))).redirect).toEqual({
			status: 303,
			location: '/instellen/totp'
		});
	});
});
