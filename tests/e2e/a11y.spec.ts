// Automated WCAG checks (axe) on the pages the offline work touches, at 390px and with something
// waiting to sync. Real screen readers are not covered. Every name is fictional.

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createOwner, expect, logIn, test } from './helpers';

async function expectNoViolations(page: Page) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

const sidewaysScroll = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('the login page has no violations', async ({ page }) => {
	await page.goto('/login');
	await expectNoViolations(page);
});

test('the settings and export pages are accessible', async ({ page }) => {
	await logIn(page, await createOwner());
	for (const path of ['/settings', '/export']) {
		await page.goto(path);
		await expectNoViolations(page);
		expect(await sidewaysScroll(page), path).toBeLessThanOrEqual(0);
	}
});

test('the pages with something waiting to sync are accessible', async ({ page }) => {
	await logIn(page, await createOwner());
	await expectNoViolations(page);
	await page.route('**/api/outbox', (route) => route.abort());
	await page.goto('/matches/new');
	const save = page.getByRole('button', { name: 'Opslaan', exact: true });
	await expect(save).toBeEnabled();
	await expectNoViolations(page);
	// The default scope is that of the last match entered, by whichever test ran before.
	await page.getByRole('radio', { name: 'Nationaal', exact: true }).check();
	await page.getByLabel('Thuisteam').fill('HC Toegankelijk H1');
	await save.click();

	const announcement = page.locator('#main p[aria-live="polite"]');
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
