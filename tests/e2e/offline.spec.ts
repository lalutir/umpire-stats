// With the network off and on again, on the production build with its real service worker. "Off" is
// the server stopped and the browser offline. Every name is fictional.

import { appendFileSync, cpSync, rmSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import type { SeededUser } from '../helpers/seed-user';
import { createOwner, expect, logIn, logInWithRecoveryCode, test } from './helpers';
import { testServer } from './server';

const server = testServer(4179);

test.describe.configure({ mode: 'serial' });
test.use({ baseURL: server.origin, serviceWorkers: 'allow', extraHTTPHeaders: {} });

test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

function query<T = Record<string, unknown>>(sql: string, ...values: unknown[]): T[] {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		return db.$client.prepare(sql).all(...values) as T[];
	} finally {
		db.$client.close();
	}
}

const matchesWithHome = (home: string) =>
	query<Record<string, unknown>>(
		'SELECT m.* FROM match m JOIN team t ON t.id = m.home_team_id WHERE t.name = ?',
		home
	);

function revokeSessions(owner: SeededUser) {
	const db = openDatabase(process.env.DATABASE_PATH!);
	db.$client
		.prepare(
			'UPDATE session SET deleted_at = updated_at WHERE user_id = (SELECT id FROM user WHERE email = ?)'
		)
		.run(owner.email);
	db.$client.close();
}

async function goOffline(context: BrowserContext) {
	await server.stop();
	await context.setOffline(true);
}

async function goOnline(context: BrowserContext) {
	await server.start();
	await context.setOffline(false);
}

const storedPages = (page: Page) =>
	page.evaluate(async () => {
		const paths: string[] = [];
		for (const name of await caches.keys()) {
			if (!name.startsWith('pages-')) continue;
			for (const request of await (await caches.open(name)).keys()) {
				paths.push(new URL(request.url).pathname);
			}
		}
		return paths;
	});

const outbox = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<{ id: string; state: string }[]>((resolve, reject) => {
				const open = indexedDB.open('knhb-outbox');
				open.onsuccess = () => {
					const read = open.result.transaction('records').objectStore('records').getAll();
					read.onsuccess = () => {
						resolve(read.result);
						open.result.close();
					};
				};
				open.onerror = () => reject(open.error);
			})
	);

/** Logged in, with the service worker in control and the core pages stored. */
async function signIn(page: Page): Promise<SeededUser> {
	const owner = await createOwner();
	await logIn(page, owner);
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await expect
		.poll(() => storedPages(page))
		.toEqual(expect.arrayContaining(['/', '/wedstrijden', '/wedstrijden/nieuw']));
	return owner;
}

const saveButton = (page: Page) => page.getByRole('button', { name: 'Opslaan', exact: true });
const offlinePanel = (page: Page) => page.getByRole('region', { name: 'Op dit apparaat' });
/** The polite live region that says how many matches still wait. */
const announcement = (page: Page) => page.locator('#inhoud p[aria-live="polite"]');

async function newMatch(page: Page, home: string) {
	await page.goto('/wedstrijden/nieuw');
	await expect(saveButton(page)).toBeEnabled();
	// The default scope is that of the last match entered, by whichever test ran before.
	await page.getByRole('radio', { name: 'Nationaal', exact: true }).check();
	await page.getByLabel('Thuisteam').fill(home);
	const id = await page.locator('input[name="id"]').inputValue();
	await saveButton(page).click();
	return id;
}

test('is installable', async ({ page, context }) => {
	await signIn(page);
	const session = await context.newCDPSession(page);
	const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
	// An automated browser profile is "off the record" to Chromium; that says nothing about the app.
	expect(installabilityErrors.filter((error) => error.errorId !== 'in-incognito')).toEqual([]);
});

test('reads the app and viewed pages without a connection', async ({ page, context }) => {
	await signIn(page);
	const id = await newMatch(page, 'HC Leesbaar H1');
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${id}`);
	await page.goto(`/wedstrijden/${id}`);
	await expect.poll(() => storedPages(page)).toContain(`/wedstrijden/${id}`);

	await goOffline(context);
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1, name: 'KNHB Statistieken' })).toBeVisible();
	await page.goto('/wedstrijden');
	await expect(page.getByRole('link', { name: /HC Leesbaar H1/ })).toBeVisible();
	await page.goto(`/wedstrijden/${id}`);
	await expect(page.getByRole('heading', { level: 1, name: /HC Leesbaar H1/ })).toBeVisible();
	await page.goto('/wedstrijden/nieuw');
	await expect(saveButton(page)).toBeEnabled();
	await page.goto('/statistieken');
	await expect(page.getByRole('heading', { level: 1, name: 'Geen verbinding' })).toBeVisible();
	await goOnline(context);
});

test('saves new and edited matches on the device and syncs them', async ({ page, context }) => {
	await signIn(page);
	const viewed = await newMatch(page, 'HC Bekeken H1');
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${viewed}`);
	await page.goto(`/wedstrijden/${viewed}/bewerken`);
	await expect.poll(() => storedPages(page)).toContain(`/wedstrijden/${viewed}/bewerken`);

	await goOffline(context);
	const id = await newMatch(page, 'HC Kelder H1');
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);
	await expect(announcement(page)).toContainText('1 wedstrijd wacht op synchronisatie.');
	await page.reload();
	await expect(offlinePanel(page)).toContainText('HC Kelder H1');

	// The unsynced match is edited again, and so is one that was viewed before.
	await offlinePanel(page).getByRole('link', { name: 'Aanpassen' }).click();
	await expect(page).toHaveURL(`/wedstrijden/nieuw?concept=${id}`);
	await expect(page.getByLabel('Thuisteam')).toHaveValue('HC Kelder H1');
	await page.getByLabel('Notities').fill('Nog iets');
	await saveButton(page).click();
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);
	await page.goto(`/wedstrijden/${viewed}/bewerken`);
	await expect(saveButton(page)).toBeEnabled();
	await page.getByLabel('Notities').fill('Offline aangevuld');
	await saveButton(page).click();
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${viewed}`);
	await expect(offlinePanel(page).getByRole('listitem')).toHaveCount(2);
	expect(matchesWithHome('HC Kelder H1')).toEqual([]);

	await goOnline(context);
	await expect(offlinePanel(page)).toHaveCount(0);
	await expect(announcement(page)).toContainText('gesynchroniseerd');
	expect(matchesWithHome('HC Kelder H1')).toMatchObject([{ id, notes: 'Nog iets' }]);
	expect(matchesWithHome('HC Bekeken H1')).toMatchObject([{ notes: 'Offline aangevuld' }]);
	expect(query('SELECT * FROM match_revision WHERE match_id = ?', viewed)).toHaveLength(2);
	expect(await outbox(page)).toEqual([]);
});

test('save and add another starts a new match when the page cannot move on', async ({ page }) => {
	const owner = await signIn(page);
	await page.goto('/wedstrijden/nieuw');
	await expect(saveButton(page)).toBeEnabled();
	revokeSessions(owner);

	const home = page.getByLabel('Thuisteam');
	for (const name of ['HC Eerste H1', 'HC Tweede H1']) {
		await page.getByRole('radio', { name: 'Nationaal', exact: true }).check();
		await home.fill(name);
		await page.getByRole('button', { name: 'Opslaan en nog een' }).click();
		// Saved on the device, and the form is blank again.
		await expect(home).toHaveValue('');
		await expect(offlinePanel(page)).toContainText(name);
	}
	await expect(offlinePanel(page).getByRole('listitem')).toHaveCount(2);
	expect(new Set((await outbox(page)).map((record) => record.id)).size).toBe(2);
});

test('keeps the outbox when the session ended, and syncs after logging in', async ({
	page,
	context
}) => {
	const owner = await signIn(page);
	await goOffline(context);
	const id = await newMatch(page, 'HC Verlopen H1');
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);

	// The session is revoked while the device is away.
	revokeSessions(owner);

	await goOnline(context);
	const login = offlinePanel(page).getByRole('link', { name: 'Inloggen' });
	await expect(login).toBeVisible();
	await expect(offlinePanel(page)).toContainText('HC Verlopen H1');
	expect(matchesWithHome('HC Verlopen H1')).toEqual([]);

	await login.click();
	await logInWithRecoveryCode(page, owner, 0, {
		stayOnPage: true,
		landOn: `/wedstrijden?wachtrij=${id}`
	});
	await expect.poll(() => matchesWithHome('HC Verlopen H1')).toMatchObject([{ id }]);
	await expect(offlinePanel(page)).toHaveCount(0);
});

test('logout warns, empties the stored pages and keeps what was not synced', async ({ page }) => {
	await signIn(page);
	await page.route('**/api/outbox', (route) => route.abort());
	const id = await newMatch(page, 'HC Uitlog H1');
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);

	let warning = '';
	page.once('dialog', (dialog) => {
		warning = dialog.message();
		void dialog.accept();
	});
	await page.getByRole('button', { name: 'Uitloggen' }).click();
	await expect(page).toHaveURL('/inloggen');
	expect(warning).toContain('niet is gesynchroniseerd');
	expect(await storedPages(page)).toEqual([]);
	expect(await outbox(page)).toMatchObject([{ id, state: 'pending' }]);
});

test('shows a refused save in Dutch, to be fixed and sent again', async ({ page }) => {
	await signIn(page);
	// The form checks with the server's own schema, so a refusal has to be staged.
	await page.route('**/api/outbox', (route) =>
		route.fulfill({ status: 400, json: { errors: { date: 'date_required' } } })
	);
	const id = await newMatch(page, 'HC Geweigerd H1');
	await expect(page.locator('#date-error')).toBeVisible();
	const reason = (await page.locator('#date-error').textContent())!.trim();
	await expect(announcement(page)).toContainText('1 wedstrijd kon niet worden gesynchroniseerd.');
	await expect(offlinePanel(page)).toContainText(`Niet gesynchroniseerd: ${reason}`);
	expect(await outbox(page)).toMatchObject([{ id, state: 'error' }]);

	await page.unroute('**/api/outbox');
	await page.goto('/wedstrijden');
	await offlinePanel(page).getByRole('link', { name: 'Aanpassen' }).click();
	await expect(page.getByLabel('Thuisteam')).toHaveValue('HC Geweigerd H1');
	await saveButton(page).click();
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${id}`);
	expect(matchesWithHome('HC Geweigerd H1')).toMatchObject([{ id }]);
	expect(await outbox(page)).toEqual([]);
});

test('never restores a deleted match, and discards only when asked', async ({ page, context }) => {
	await signIn(page);
	const id = await newMatch(page, 'HC Gewist H1');
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${id}`);
	await page.goto(`/wedstrijden/${id}/bewerken`);
	await expect.poll(() => storedPages(page)).toContain(`/wedstrijden/${id}/bewerken`);

	await goOffline(context);
	await page.goto(`/wedstrijden/${id}/bewerken`);
	await expect(saveButton(page)).toBeEnabled();
	await page.getByLabel('Notities').fill('Te laat');
	await saveButton(page).click();
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);
	const db = openDatabase(process.env.DATABASE_PATH!);
	db.$client.prepare('UPDATE match SET deleted_at = updated_at WHERE id = ?').run(id);
	db.$client.close();

	await goOnline(context);
	const panel = offlinePanel(page);
	await expect(panel).toContainText('Niet gesynchroniseerd:');
	await expect(panel.getByRole('link', { name: 'Aanpassen' })).toHaveCount(0);
	const remove = panel.getByRole('button', { name: 'Verwijderen van dit apparaat' });

	page.once('dialog', (dialog) => void dialog.dismiss());
	await remove.click();
	await expect(panel).toContainText('HC Gewist H1');

	page.once('dialog', (dialog) => void dialog.accept());
	await remove.click();
	await expect(panel).toHaveCount(0);
	// Hidden, never erased.
	expect(await outbox(page)).toMatchObject([{ id, discardedAt: expect.any(String) }]);
	expect(matchesWithHome('HC Gewist H1')).toMatchObject([{ notes: null }]);
});

test('logout without a connection empties the stored pages and says the session lives on', async ({
	page,
	context
}) => {
	await signIn(page);
	await goOffline(context);
	const id = await newMatch(page, 'HC Zonderbereik H1');
	await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);

	await page.getByRole('button', { name: 'Uitloggen' }).click();
	await expect(page.getByRole('alert')).toContainText('je sessie is nog niet beëindigd');
	expect(await storedPages(page)).toEqual([]);
	expect(await outbox(page)).toMatchObject([{ id, state: 'pending' }]);
	await goOnline(context);
});

test('offers an update, activates it on request and keeps the outbox', async ({ browser }) => {
	// A copy of the build, so a "new version" never touches build/ itself. Inside the repository,
	// so it finds node_modules.
	const copy = 'test-results/update-build';
	rmSync(copy, { recursive: true, force: true });
	cpSync('build', copy, { recursive: true });
	const updating = testServer(4180, copy);
	await updating.start();
	const context = await browser.newContext({
		baseURL: updating.origin,
		serviceWorkers: 'allow',
		extraHTTPHeaders: {},
		viewport: { width: 390, height: 844 }
	});
	try {
		const page = await context.newPage();
		await signIn(page);
		await page.route('**/api/outbox', (route) => route.abort());
		const id = await newMatch(page, 'HC Nieuw H1');
		await expect(page).toHaveURL(`/wedstrijden?wachtrij=${id}`);
		const prompt = page.getByText('Er is een nieuwe versie van de app.');
		await expect(prompt).toHaveCount(0);

		// The server now has another worker. adapter-node reads file sizes at start.
		await updating.stop();
		const worker = `${copy}/client/service-worker.js`;
		appendFileSync(worker, '\n// a new version\n');
		for (const suffix of ['.br', '.gz']) rmSync(worker + suffix, { force: true });
		await updating.start();
		await page.reload();

		await expect(prompt).toBeVisible();
		const state = () =>
			page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
		expect(await state()).toBe(true);

		const reloaded = page.waitForEvent('load');
		await page.getByRole('button', { name: 'Nu bijwerken' }).click();
		await reloaded;
		await expect.poll(state).toBe(false);
		await expect(prompt).toHaveCount(0);
		expect(await outbox(page)).toMatchObject([{ id }]);
		await expect.poll(() => storedPages(page)).toContain('/wedstrijden/nieuw');
	} finally {
		await context.close();
		await updating.stop();
	}
});
