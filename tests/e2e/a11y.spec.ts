// Automated WCAG checks (axe) at 390px on the login, second factor, TOTP setup and main match
// pages, their error states, and the pages with something waiting to sync. Real screen readers are not covered. Every name is fictional.

import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { codeNow, createOwner, expect, logIn, submitPassword, test } from './helpers';

async function expectNoViolations(page: Page) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

const sidewaysScroll = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('the login page has no violations', async ({ page }) => {
	await page.goto('/inloggen');
	await expectNoViolations(page);
});

test('the settings and export pages are accessible', async ({ page }) => {
	await logIn(page, await createOwner());
	for (const path of ['/instellingen', '/exporteren']) {
		await page.goto(path);
		await expectNoViolations(page);
		expect(await sidewaysScroll(page), path).toBeLessThanOrEqual(0);
	}
});

test('the pages with something waiting to sync are accessible', async ({ page }) => {
	await logIn(page, await createOwner());
	await expectNoViolations(page);
	await page.route('**/api/outbox', (route) => route.abort());
	await page.goto('/wedstrijden/nieuw');
	const save = page.getByRole('button', { name: 'Opslaan', exact: true });
	await expect(save).toBeEnabled();
	await expectNoViolations(page);
	// The default scope is that of the last match entered, by whichever test ran before.
	await page.getByRole('radio', { name: 'Nationaal', exact: true }).check();
	await page.getByLabel('Thuisteam').fill('HC Toegankelijk H1');
	await save.click();

	const announcement = page.locator('#inhoud p[aria-live="polite"]');
	await expect(announcement).toContainText('1 wedstrijd wacht op synchronisatie.');
	await expectNoViolations(page);
	expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

	// The button is reached and used with the keyboard.
	const syncNow = page.getByRole('button', { name: 'Nu synchroniseren' });
	await syncNow.focus();
	await expect(syncNow).toBeFocused();
	expect((await syncNow.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await page.unroute('**/api/outbox');
	await page.keyboard.press('Enter');
	await expect(announcement).toContainText('Alles is gesynchroniseerd.');
});

/** A field in error says so, and its description is the message. */
async function expectFieldError(field: Locator, message: RegExp) {
	await expect(field).toHaveAttribute('aria-invalid', 'true');
	await expect(field).toHaveAccessibleDescription(message);
}

async function expectAccessible(page: Page) {
	await expectNoViolations(page);
	expect(await sidewaysScroll(page), page.url()).toBeLessThanOrEqual(0);
}

test('the password step and the second step are accessible, also with an error', async ({
	page
}) => {
	const owner = await createOwner();
	await submitPassword(page, { email: owner.email, password: 'een-verkeerd-wachtwoord-1' });
	await expectFieldError(page.getByLabel('E-mailadres'), /Inloggen is niet gelukt/);
	await expectFieldError(page.getByLabel('Wachtwoord'), /Inloggen is niet gelukt/);
	await expectAccessible(page);

	await submitPassword(page, owner);
	const code = page.getByLabel('Code', { exact: true });
	await expect(code).not.toHaveAttribute('aria-invalid', /./);
	await expectAccessible(page);
	await code.fill(codeNow(owner.secret!, 5));
	await page.getByRole('button', { name: 'Bevestigen' }).click();
	await expectFieldError(code, /Deze code is niet geldig.*Zes cijfers/s);
	await expectAccessible(page);
});

test('TOTP setup, its error and the recovery codes are accessible', async ({ page }) => {
	const owner = await createOwner({ totp: false });
	await submitPassword(page, owner);
	await expect(page).toHaveURL(/\/instellen\/totp$/);
	await expectAccessible(page);
	const key = (await page.locator('.key code').innerText()).replace(/\s/g, '');
	const code = page.getByLabel('Code uit de app');
	await code.fill(codeNow(key, 5));
	await page.getByRole('button', { name: 'Bevestigen' }).click();
	await expectFieldError(code, /Deze code is niet geldig/);
	await expectAccessible(page);
	await code.fill(codeNow(key));
	await page.getByRole('button', { name: 'Bevestigen' }).click();
	await expect(page.getByRole('list', { name: 'Herstelcodes' })).toBeVisible();
	await expectAccessible(page);
});

test('the settings page is accessible with a refused recovery-code request', async ({ page }) => {
	await logIn(page, await createOwner());
	await page.goto('/instellingen');
	const code = page.getByLabel('Code uit de app');
	await code.fill('000000');
	await page.getByRole('button', { name: 'Nieuwe herstelcodes maken' }).click();
	await expectFieldError(code, /Deze code is niet geldig/);
	await expectAccessible(page);
});

test('the match list, form, detail, edit and not-found pages are accessible', async ({ page }) => {
	await logIn(page, await createOwner());
	await page.goto('/wedstrijden/nieuw');
	const another = page.getByRole('button', { name: 'Opslaan en nog een' });
	await expect(page.getByRole('button', { name: 'Opslaan', exact: true })).toBeEnabled();

	await page.getByRole('radio', { name: 'Internationaal' }).check();
	const grade = page.getByLabel('Toernooicijfer (1 tot 10)');
	await grade.fill('11');
	await another.click();
	await expect(grade).toHaveAttribute('aria-invalid', 'true');
	await expectAccessible(page);

	await page.getByRole('radio', { name: 'Nationaal', exact: true }).check();
	await page.getByLabel('Thuisteam').fill('HC Axecontrole H1');
	const id = await page.locator('input[name="id"]').inputValue();
	await another.click();
	await expect(page).toHaveURL(`/wedstrijden/nieuw?opgeslagen=${id}`);

	for (const path of [
		'/wedstrijden',
		`/wedstrijden/${id}`,
		`/wedstrijden/${id}/bewerken`,
		'/bestaat-niet'
	]) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expectAccessible(page);
	}
});

test('the fallback error page is accessible', async ({ page }) => {
	const html = readFileSync(resolve(import.meta.dirname, '../../src/error.html'), 'utf8');
	await page.setContent(html.replaceAll('%sveltekit.status%', '500'));
	await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
	await expectAccessible(page);
});
