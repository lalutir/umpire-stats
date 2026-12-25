// The Dutch addresses on the built server (ADR 0013): old bookmarks still work, and the refusals
// the server writes itself are Dutch.

import { createOwner, expect, logIn, test } from './helpers';

const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

test('an old filtered bookmark keeps its selection', async ({ page, context }) => {
	await logIn(page, await createOwner());
	// A page of its own: the shared one fails on a redirect, which is the point here.
	const bookmark = await context.newPage();
	await bookmark.goto('/matches?status=played&sort=date&dir=asc');
	await expect(bookmark).toHaveURL('/wedstrijden?status=gespeeld&sorteer=datum&richting=oplopend');
	await bookmark.locator('summary', { hasText: 'Filteren en sorteren' }).click();
	await expect(bookmark.getByLabel('Sorteren op')).toHaveValue('datum');
	await bookmark.close();
});

test('the server refuses in Dutch', async ({ request, baseURL }) => {
	const foreign = await request.post('/inloggen?/wachtwoord', {
		headers: { ...FORM, origin: 'https://evil.example' },
		data: 'email=a'
	});
	expect(foreign.status()).toBe(403);
	expect(await foreign.text()).toBe('Dit verzoek is geweigerd.');

	const large = await request.post('/inloggen?/wachtwoord', {
		headers: { ...FORM, origin: baseURL! },
		data: `email=${'a'.repeat(17_000)}`
	});
	expect(large.status()).toBe(413);
	expect(await large.text()).toBe('Het verzoek is te groot.');
});

test('a post to a page without actions is answered in Dutch', async ({ page, baseURL }) => {
	await logIn(page, await createOwner());
	const response = await page.request.post('/statistieken', {
		headers: { ...FORM, origin: baseURL!, accept: 'text/html' },
		data: 'x=1'
	});
	expect(response.status()).toBe(405);
	const body = await response.text();
	expect(body).toContain('lang="nl"');
	expect(body).not.toMatch(/method not allowed|no actions exist/i);
});

// Words the database stores; a person sees their Dutch labels. And no date as it is stored.
const RAW =
	/\b(outdoor|indoor|national|international|scheduled|played|cancelled|umpire|home_team|away_team|refassist_pdf)\b|\d{4}-\d{2}-\d{2}/;

test('a saved match is shown without stored values or ISO dates', async ({ page }) => {
	await logIn(page, await createOwner());
	await page.goto('/wedstrijden/nieuw');
	const save = page.getByRole('button', { name: 'Opslaan', exact: true });
	await expect(save).toBeEnabled();
	const id = await page.locator('input[name="id"]').inputValue();
	await page.getByLabel('Thuisteam').fill('HC Datumveld H1');
	await page.getByLabel('Uitteam').fill('HC Datumduin H1');
	await save.click();
	await expect(page).not.toHaveURL(/\/nieuw/);

	for (const path of ['/wedstrijden', `/wedstrijden/${id}`, '/wedstrijden/bulkbewerken']) {
		await page.goto(path);
		await expect(page.getByRole('main')).toContainText('HC Datumveld H1');
		expect(await page.getByRole('main').innerText(), path).not.toMatch(RAW);
	}
});
