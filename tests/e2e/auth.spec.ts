import type { APIResponse } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { formatLocalDateTime } from '../../src/lib/time';
import {
	codeNow,
	createOwner,
	expect,
	logIn,
	logInWithRecoveryCode,
	newDevice,
	submitPassword,
	test,
	watchForCspViolations
} from './helpers';

const HTML = { accept: 'text/html' };
const EVIL = 'https://evil.example';

test.describe('default deny', () => {
	test('an anonymous visit to / or an unknown path ends on the Dutch login page', async ({
		page,
		baseURL
	}) => {
		await page.goto('/');
		await expect(page).toHaveURL(/\/inloggen$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Inloggen' })).toBeVisible();
		await expect(page.locator('html')).toHaveAttribute('lang', 'nl');

		await page.goto('/bestaat-niet');
		await expect(page).toHaveURL(/\/inloggen\?verder=%2Fbestaat-niet$/);
		// a path that starts with // (not a host): sent as is, never read as another site
		await page.goto(`${baseURL}//evil.example/x`);
		await expect(page).toHaveURL(/\/inloggen$/);
	});

	test('non-HTML and API requests get 401, never a page or a redirect', async ({ request }) => {
		for (const path of ['/instellingen', '/api/matches', '/instellen/totp', '/uitloggen']) {
			const response = await request.get(path, { maxRedirects: 0 });
			expect(response.status(), path).toBe(401);
			expect(response.headers()['location']).toBeUndefined();
		}
		const post = await request.post('/instellingen?/intrekken', { maxRedirects: 0 });
		expect(post.status()).toBe(401);
	});

	test('the public files need no session', async ({ request }) => {
		for (const path of [
			'/healthz',
			'/manifest.webmanifest',
			'/service-worker.js',
			'/icons/icon.svg'
		]) {
			const response = await request.get(path);
			expect(response.status(), path).toBe(200);
			expect(response.headers()['set-cookie'], path).toBeUndefined();
		}
	});

	test('there is no registration or password reset page', async ({ request }) => {
		for (const path of [
			'/register',
			'/signup',
			'/sign-up',
			'/reset-password',
			'/forgot-password'
		]) {
			const response = await request.get(path, { headers: HTML, maxRedirects: 0 });
			expect(response.status(), path).toBe(303);
			expect(response.headers()['location'], path).toMatch(/^\/inloggen/);
		}
	});
});

test.describe('login with a second factor', () => {
	test('password, then a TOTP code, reaches the app; the session list shows this device', async ({
		page
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);
		await expect(page.getByRole('heading', { level: 1, name: 'KNHB Statistieken' })).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toBeVisible();

		await page.getByRole('link', { name: 'Instellingen' }).click();
		await expect(page).toHaveURL(/\/instellingen$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Instellingen' })).toBeVisible();

		const sessions = page
			.getByRole('region', { name: 'Ingelogde apparaten' })
			.getByRole('listitem');
		await expect(sessions).toHaveCount(1);
		await expect(sessions.first().getByText('Dit apparaat', { exact: true })).toBeVisible();

		// Times are formatted on the server in Europe/Amsterdam (rule 5): the visible text equals
		// the Amsterdam rendering of the machine-readable value next to it.
		const created = sessions.first().locator('time').first();
		const iso = await created.getAttribute('datetime');
		expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
		await expect(created).toHaveText(formatLocalDateTime(iso!));
		await expect(created).toHaveText(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);
	});

	test('a wrong password gives one generic Dutch message with the focus on the summary', async ({
		page
	}) => {
		const owner = await createOwner();
		const answer = page.waitForResponse(
			(response) => response.request().method() === 'POST' && response.url().includes('/inloggen')
		);
		await submitPassword(page, { email: owner.email, password: 'een-verkeerd-wachtwoord-1' });
		expect((await answer).status()).toBe(401);
		const summary = page.locator('.error-summary');
		await expect(summary).toContainText('Inloggen is niet gelukt');
		await expect(summary).toBeFocused();
		// the same text for an address that does not exist
		await submitPassword(page, {
			email: 'niemand@example.test',
			password: 'een-verkeerd-wachtwoord-1'
		});
		await expect(page.locator('.error-summary')).toContainText('Inloggen is niet gelukt');
		// the password is never sent back into the form
		await expect(page.getByLabel('Wachtwoord')).toHaveValue('');
	});

	test('a wrong code keeps the person on the second step', async ({ page }) => {
		const owner = await createOwner();
		await submitPassword(page, owner);
		const wrong = codeNow(owner.secret!, 5);
		await page.getByLabel('Code', { exact: true }).fill(wrong);
		await page.getByRole('button', { name: 'Bevestigen' }).click();
		await expect(page.locator('.error-summary')).toContainText('Deze code is niet geldig');
		await expect(page.getByRole('heading', { level: 1, name: 'Tweede stap' })).toBeVisible();
		// a password-only session reaches nothing else
		await page.goto('/instellingen');
		await expect(page).toHaveURL(/\/inloggen\?verder=%2Finstellingen$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Tweede stap' })).toBeVisible();
	});

	test('a TOTP code works once: the same code is refused the second time', async ({
		page,
		browser,
		baseURL
	}) => {
		const owner = await createOwner();
		// one code, computed once, so a 30-second boundary cannot turn the replay into a new code
		const code = codeNow(owner.secret!);
		await logIn(page, owner, { code });
		const other = await newDevice(browser, baseURL!);
		await submitPassword(other.page, owner);
		await other.page.getByLabel('Code', { exact: true }).fill(code);
		await other.page.getByRole('button', { name: 'Bevestigen' }).click();
		await expect(other.page.locator('.error-summary')).toContainText('Deze code is niet geldig');
		await other.context.close();
	});

	test('a recovery code works once, from a second device', async ({ page, browser, baseURL }) => {
		const owner = await createOwner();
		await logIn(page, owner);
		const other = await newDevice(browser, baseURL!);
		await logInWithRecoveryCode(other.page, owner, 0);
		await other.context.close();

		const again = await newDevice(browser, baseURL!);
		await submitPassword(again.page, owner);
		await again.page.getByLabel('Code', { exact: true }).fill(owner.recoveryCodes![0]);
		await again.page.getByRole('button', { name: 'Bevestigen' }).click();
		await expect(again.page.locator('.error-summary')).toContainText('Deze code is niet geldig');
		await again.context.close();
	});

	test('logout, then a reload lands on /login; logging in again returns to the page asked for', async ({
		page
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);
		await page.goto('/instellingen');
		await page.getByRole('button', { name: 'Uitloggen', exact: true }).click();
		await expect(page).toHaveURL(/\/inloggen$/);

		await page.goto('/instellingen');
		await expect(page).toHaveURL(/\/inloggen\?verder=%2Finstellingen$/);
		await page.reload();
		await expect(page).toHaveURL(/\/inloggen\?verder=%2Finstellingen$/);

		await logInWithRecoveryCode(page, owner, 1, { landOn: /\/instellingen$/, stayOnPage: true });
		await expect(page.getByRole('heading', { level: 1, name: 'Instellingen' })).toBeVisible();
	});

	test('uses real labels, autocomplete hints and tap targets that fit a phone', async ({
		page
	}) => {
		await page.goto('/inloggen');
		await expect(page.getByLabel('E-mailadres')).toHaveAttribute('autocomplete', 'username');
		await expect(page.getByLabel('Wachtwoord')).toHaveAttribute('autocomplete', 'current-password');
		const button = page.getByRole('button', { name: 'Inloggen' });
		expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		expect((await page.getByLabel('E-mailadres').boundingBox())!.height).toBeGreaterThanOrEqual(44);
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);

		const owner = await createOwner();
		await submitPassword(page, owner);
		await expect(page.getByLabel('Code', { exact: true })).toHaveAttribute(
			'autocomplete',
			'one-time-code'
		);
	});
});

test.describe('forced TOTP setup', () => {
	test('a user without TOTP can only reach the setup page, then gets one-time recovery codes', async ({
		page
	}) => {
		const owner = await createOwner({ totp: false });
		await submitPassword(page, owner);
		await expect(page).toHaveURL(/\/instellen\/totp$/);
		await expect(
			page.getByRole('heading', { level: 1, name: 'Authenticator instellen' })
		).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toHaveCount(0);

		// every other page bounces back to the setup page
		for (const path of ['/', '/instellingen']) {
			await page.goto(path);
			await expect(page).toHaveURL(/\/instellen\/totp$/);
		}

		const key = (await page.locator('.key code').innerText()).replace(/\s/g, '');
		expect(key).toMatch(/^[A-Z2-7]{32}$/);
		await expect(page.getByRole('link', { name: 'Open in authenticator-app' })).toHaveAttribute(
			'href',
			/^otpauth:\/\/totp\//
		);
		// the same secret after a reload (the setup is not confirmed yet)
		await page.reload();
		expect((await page.locator('.key code').innerText()).replace(/\s/g, '')).toBe(key);

		await page.getByLabel('Code uit de app').fill(codeNow(key, 3));
		await page.getByRole('button', { name: 'Bevestigen' }).click();
		await expect(page.locator('.error-summary')).toContainText('Deze code is niet geldig');

		await page.getByLabel('Code uit de app').fill(codeNow(key));
		await page.getByRole('button', { name: 'Bevestigen' }).click();
		await expect(
			page.getByRole('heading', { level: 1, name: 'Bewaar je herstelcodes' })
		).toBeVisible();
		const codes = page.getByRole('list', { name: 'Herstelcodes' }).getByRole('listitem');
		await expect(codes).toHaveCount(10);
		for (const text of await codes.allInnerTexts())
			expect(text).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);

		await page.getByRole('link', { name: 'Ik heb ze bewaard, naar de app' }).click();
		await expect(page).toHaveURL('/');
		await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toBeVisible();

		// the codes are not shown again, and the setup page is closed for a fully logged-in session
		await page.goto('/instellen/totp');
		await expect(page).toHaveURL('/');
		await page.goto('/instellingen');
		await expect(page.getByText('Nog bruikbare herstelcodes')).toContainText('10');
		await expect(page.getByRole('list', { name: 'Herstelcodes' })).toHaveCount(0);
	});
});

test.describe('settings: sessions', () => {
	test('lists both devices, revokes the other one, which is then logged out', async ({
		page,
		browser,
		baseURL
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);
		const other = await newDevice(browser, baseURL!);
		await logInWithRecoveryCode(other.page, owner, 0);

		await page.goto('/instellingen');
		const sessions = page
			.getByRole('region', { name: 'Ingelogde apparaten' })
			.getByRole('listitem');
		await expect(sessions).toHaveCount(2);
		await expect(page.getByText('Dit apparaat', { exact: true })).toHaveCount(1);

		await page.getByRole('button', { name: /Apparaat uitloggen/ }).click();
		await expect(page.getByText('Het apparaat is uitgelogd.')).toBeVisible();
		await expect(sessions).toHaveCount(1);

		await other.page.reload();
		await expect(other.page).toHaveURL(/\/inloggen$/);
		await other.context.close();
	});

	test('"overal elders uitloggen" keeps this device and ends the others', async ({
		page,
		browser,
		baseURL
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);
		const second = await newDevice(browser, baseURL!);
		await logInWithRecoveryCode(second.page, owner, 0);
		const third = await newDevice(browser, baseURL!);
		await logInWithRecoveryCode(third.page, owner, 1);

		await page.goto('/instellingen');
		await page.getByRole('button', { name: 'Overal elders uitloggen' }).click();
		await expect(page.getByText('Alle andere apparaten zijn uitgelogd.')).toBeVisible();
		await expect(
			page.getByRole('region', { name: 'Ingelogde apparaten' }).getByRole('listitem')
		).toHaveCount(1);
		for (const device of [second, third]) {
			await device.page.reload();
			await expect(device.page).toHaveURL(/\/inloggen$/);
			await device.context.close();
		}
	});

	test('new recovery codes need a current authenticator code', async ({ page }) => {
		const owner = await createOwner();
		await logInWithRecoveryCode(page, owner, 0);
		await page.goto('/instellingen');
		await page.getByLabel('Code uit de app').fill('000000');
		await page.getByRole('button', { name: 'Nieuwe herstelcodes maken' }).click();
		await expect(page.locator('.error-summary')).toContainText('Deze code is niet geldig');

		await page.getByLabel('Code uit de app').fill(codeNow(owner.secret!));
		await page.getByRole('button', { name: 'Nieuwe herstelcodes maken' }).click();
		await expect(page.getByRole('heading', { name: 'Je nieuwe herstelcodes' })).toBeVisible();
		await expect(
			page.getByRole('list', { name: 'Herstelcodes' }).getByRole('listitem')
		).toHaveCount(10);
	});
});

test.describe('the session cookie', () => {
	test('has the __Host- prefix and the right flags on the wire, and changes at every step', async ({
		request,
		baseURL
	}) => {
		const owner = await createOwner();
		// accept: text/html makes it a plain form post (with other Accept values SvelteKit answers
		// an action with JSON and status 200)
		const headers = { origin: baseURL!, accept: 'text/html' };
		const setCookies = (response: APIResponse) =>
			response
				.headersArray()
				.filter((header) => header.name.toLowerCase() === 'set-cookie')
				.map((header) => header.value);

		const first = await request.post('/inloggen?/wachtwoord', {
			form: { email: owner.email, password: owner.password },
			headers,
			maxRedirects: 0
		});
		expect(first.status()).toBe(303);
		const [pending] = setCookies(first);
		expect(setCookies(first)).toHaveLength(1);
		expect(pending).toMatch(/^__Host-session=[A-Za-z0-9_-]{43};/);
		expect(pending).toMatch(/;\s*Path=\/(;|$)/);
		expect(pending).toMatch(/;\s*HttpOnly(;|$)/);
		expect(pending).toMatch(/;\s*Secure(;|$)/);
		expect(pending).toMatch(/;\s*SameSite=Lax(;|$)/);
		expect(pending).not.toMatch(/Domain=/i);

		const second = await request.post('/inloggen?/code', {
			form: { code: codeNow(owner.secret!) },
			headers,
			maxRedirects: 0
		});
		expect(second.status()).toBe(303);
		const [active] = setCookies(second);
		expect(active).toMatch(/^__Host-session=[A-Za-z0-9_-]{43};/);
		expect(active.split(';')[0]).not.toBe(pending.split(';')[0]); // rotated at the second step
		expect(active).toMatch(/Max-Age=7776000/); // 90 days
		expect(pending).toMatch(/Max-Age=900/); // 15 minutes

		const settings = await request.get('/instellingen', { headers: HTML, maxRedirects: 0 });
		expect(settings.status()).toBe(200);
		expect(settings.headers()['cache-control']).toBe('no-store');
	});

	test('the browser keeps it as a Secure, HttpOnly, SameSite=Lax cookie on a host-only path', async ({
		page,
		context
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);
		const cookies = (await context.cookies()).filter((cookie) => cookie.name === '__Host-session');
		expect(cookies).toHaveLength(1);
		expect(cookies[0]).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
		// not readable from page scripts
		expect(await page.evaluate(() => document.cookie)).not.toContain('__Host-session');
	});
});

test.describe('Content-Security-Policy', () => {
	function policyOf(headers: { name: string; value: string }[]): string {
		const policies = headers.filter(
			(header) => header.name.toLowerCase() === 'content-security-policy'
		);
		expect(policies, 'exactly one Content-Security-Policy header').toHaveLength(1);
		return policies[0].value;
	}

	test('one header with a fresh nonce per response, no unsafe-inline or unsafe-eval', async ({
		page
	}) => {
		const nonces = new Set<string>();
		for (let i = 0; i < 2; i += 1) {
			const response = await page.goto('/inloggen');
			const policy = policyOf(await response!.headersArray());
			expect(policy).not.toMatch(/unsafe-inline|unsafe-eval/);
			expect(policy).toMatch(/default-src 'self'/);
			expect(policy).toMatch(/object-src 'none'/);
			expect(policy).toMatch(/base-uri 'self'/);
			expect(policy).toMatch(/form-action 'self'/);
			expect(policy).toMatch(/frame-ancestors 'none'/);
			const nonce = policy.match(/script-src[^;]*'nonce-([^']+)'/)?.[1];
			expect(nonce).toBeTruthy();
			nonces.add(nonce!);
		}
		expect(nonces.size).toBe(2);
	});

	test('login, second step, setup, settings and the error page run without a violation', async ({
		page,
		browser,
		baseURL
	}) => {
		const problems = watchForCspViolations(page);
		const policyFor = async (path: string) => {
			const response = await page.goto(path);
			return policyOf(await response!.headersArray());
		};

		await policyFor('/inloggen');
		const owner = await createOwner();
		await submitPassword(page, owner);
		await expect(page.getByRole('heading', { level: 1, name: 'Tweede stap' })).toBeVisible();
		await page.getByLabel('Code', { exact: true }).fill(codeNow(owner.secret!));
		await page.getByRole('button', { name: 'Bevestigen' }).click();
		await expect(page).toHaveURL('/');

		for (const path of ['/instellingen', '/bestaat-niet']) {
			const policy = await policyFor(path);
			expect(policy).not.toMatch(/unsafe-inline|unsafe-eval/);
		}

		const fresh = await createOwner({ totp: false });
		const { context: other, page: setupPage } = await newDevice(browser, baseURL!);
		const setupProblems = watchForCspViolations(setupPage);
		await submitPassword(setupPage, fresh);
		const setup = await setupPage.goto('/instellen/totp');
		expect(policyOf(await setup!.headersArray())).not.toMatch(/unsafe-(inline|eval)/);
		await expect(
			setupPage.getByRole('heading', { level: 1, name: 'Authenticator instellen' })
		).toBeVisible();
		await other.close();

		expect([...problems, ...setupProblems]).toEqual([]);
	});

	test('login and authenticated pages are not cacheable', async ({ page }) => {
		const login = await page.goto('/inloggen');
		expect(login!.headers()['cache-control']).toBe('no-store');
		const owner = await createOwner();
		await logIn(page, owner);
		const settings = await page.goto('/instellingen');
		expect(settings!.headers()['cache-control']).toBe('no-store');
	});
});

test.describe('CSRF', () => {
	test('a cross-origin form post to /login is refused, also with the opaque origin', async ({
		request
	}) => {
		const owner = await createOwner();
		for (const origin of [EVIL, 'null', 'http://127.0.0.1:1']) {
			const response = await request.post('/inloggen?/wachtwoord', {
				form: { email: owner.email, password: owner.password },
				headers: { origin },
				maxRedirects: 0
			});
			expect(response.status(), origin).toBe(403);
			expect(response.headers()['set-cookie'], origin).toBeUndefined();
		}
	});

	test('a cross-origin POST to /logout does not log out; GET /logout does nothing', async ({
		page
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);

		const foreign = await page.request.post('/uitloggen', {
			headers: { origin: EVIL },
			maxRedirects: 0
		});
		expect(foreign.status()).toBe(403);
		const get = await page.request.get('/uitloggen', { maxRedirects: 0 });
		expect(get.status()).toBe(405);

		await page.goto('/instellingen');
		await expect(page.getByRole('heading', { level: 1, name: 'Instellingen' })).toBeVisible();
	});

	test('a cross-origin session revoke is refused', async ({ page, browser, baseURL }) => {
		const owner = await createOwner();
		await logIn(page, owner);
		const other = await newDevice(browser, baseURL!);
		await logInWithRecoveryCode(other.page, owner, 0);

		await page.goto('/instellingen');
		const sessionId = await page.locator('input[name="sessionId"]').first().inputValue();
		const response = await page.request.post('/instellingen?/intrekken', {
			form: { sessionId },
			headers: { origin: EVIL },
			maxRedirects: 0
		});
		expect(response.status()).toBe(403);
		await other.page.reload();
		await expect(other.page).toHaveURL('/');
		await other.context.close();
	});

	test('state-changing /api requests need the same Origin and X-Requested-With: fetch', async ({
		page,
		baseURL
	}) => {
		const owner = await createOwner();
		await logIn(page, owner);
		const post = (headers: Record<string, string>) =>
			page.request.post('/api/anything', { headers, maxRedirects: 0 });
		expect((await post({})).status()).toBe(403);
		expect((await post({ origin: baseURL! })).status()).toBe(403);
		expect((await post({ 'x-requested-with': 'fetch' })).status()).toBe(403);
		expect((await post({ origin: EVIL, 'x-requested-with': 'fetch' })).status()).toBe(403);
		// both present: past the guard (and then simply not found: there is no such route)
		expect((await post({ origin: baseURL!, 'x-requested-with': 'fetch' })).status()).toBe(404);
	});
});

test.describe('hardening', () => {
	test('pages and refusals are marked noindex', async ({ page, request }) => {
		const response = await page.goto('/inloggen');
		expect(response!.headers()['x-robots-tag']).toBe('noindex, nofollow');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex, nofollow'
		);
		const refused = await request.get('/instellingen', { maxRedirects: 0 });
		expect(refused.headers()['x-robots-tag']).toBe('noindex, nofollow');
		expect(refused.headers()['content-language']).toBe('nl');
	});

	test('an oversized anonymous login is refused', async ({ request, baseURL }) => {
		const response = await request.post('/inloggen?/wachtwoord', {
			form: { email: 'a'.repeat(32 * 1024), password: 'x' },
			headers: { origin: baseURL!, accept: 'text/html' },
			maxRedirects: 0
		});
		expect(response.status()).toBe(413);
	});

	test('a made-up X-Forwarded-For entry does not change the recorded address', async ({
		request,
		baseURL
	}) => {
		const owner = await createOwner();
		// what a proxy passes on: whatever the client claimed, then the address it connected from
		for (const forged of ['192.0.2.1', '198.51.100.2']) {
			const response = await request.post('/inloggen?/wachtwoord', {
				form: { email: owner.email, password: 'een-verkeerd-wachtwoord-1' },
				headers: {
					origin: baseURL!,
					accept: 'text/html',
					'x-forwarded-for': `${forged}, 10.251.0.1`
				},
				maxRedirects: 0
			});
			expect(response.status()).toBe(401);
		}
		const db = openDatabase(process.env.DATABASE_PATH!);
		try {
			const rows = db.$client
				.prepare(
					"SELECT ip_hash FROM audit_log WHERE user_id = ? AND action = 'auth.login.password_failed'"
				)
				.all(owner.user.id) as { ip_hash: string }[];
			expect(rows).toHaveLength(2);
			expect(rows[0].ip_hash).toBeTruthy();
			expect(rows[0].ip_hash).toBe(rows[1].ip_hash);
		} finally {
			db.$client.close();
		}
	});
});
