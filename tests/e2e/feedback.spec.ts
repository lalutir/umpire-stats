// Typed feedback on the production build at 390px: add a tip, make it a development point, see it
// on the start page, finish it, delete and put back. Every name is fictional.

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

async function expectAccessible(page: Page) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		),
		page.url()
	).toBeLessThanOrEqual(0);
}

test('a tip becomes a development point, is finished, deleted and put back', async ({ page }) => {
	const violations = watchForCspViolations(page);
	const tag = `e2e-${Date.now()}`;
	await logIn(page, await createOwner());

	await page.getByRole('link', { name: 'Feedback', exact: true }).click();
	await page.getByRole('link', { name: 'Nieuwe feedback' }).click();
	await page.getByRole('button', { name: 'Opslaan' }).click();
	await expect(page.getByRole('alert')).toContainText('Tekst: dit veld is verplicht.');
	await expectAccessible(page);

	await page.getByLabel('Van wie').selectOption({ label: 'Scheidsrechterscoach' });
	await page.getByLabel('Soort').selectOption({ label: 'Tip' });
	await page.getByLabel('Tekst').fill(`Eerste regel ${tag}\nTweede regel`);
	await page.getByRole('button', { name: 'Opslaan' }).click();
	await expect(page.getByRole('status')).toHaveText('De feedback is opgeslagen.');
	const address = new URL(page.url()).pathname;

	await page.getByLabel('Status van het ontwikkelpunt').selectOption({ label: 'Open' });
	await page.getByRole('button', { name: 'Status opslaan' }).click();
	await expectAccessible(page);

	await page.goto('/');
	const point = page.getByRole('link', { name: new RegExp(tag) });
	await expect(point).toContainText('Open');
	await expect(point.locator('.written')).toHaveCSS('white-space', 'pre-wrap');

	await page.goto('/feedback');
	await expect(page.getByRole('heading', { name: 'Automatische samenvatting' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Eigen feedback' })).toBeVisible();
	await expectAccessible(page);

	await page.goto(address);
	await page.getByLabel('Status van het ontwikkelpunt').selectOption({ label: 'Afgerond' });
	await page.getByRole('button', { name: 'Status opslaan' }).click();
	await page.goto('/');
	await expect(page.getByText(tag)).toHaveCount(0);

	await page.goto(address);
	await page.locator('summary', { hasText: 'Verwijderen' }).click();
	await page.getByRole('button', { name: 'Feedback verwijderen' }).click();
	await expect(page.getByText('Deze feedback is verwijderd.')).toBeVisible();
	await page.goto('/feedback?verwijderd=1');
	await page
		.getByRole('listitem')
		.filter({ hasText: tag })
		.getByRole('button', { name: 'Terugzetten' })
		.click();
	await expect(page.getByRole('status')).toHaveText('De feedback is teruggezet.');

	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto('/feedback');
	await expectAccessible(page);
	expect(violations).toEqual([]);
});
