// Season and competition management on the production build at 390x844: create a season and a
// national competition, find it in the match form, roll the season over, merge two teams. Every
// name is fictional; the database is shared, so the season is one no other test uses.

import type { Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { createTeam } from '../../src/lib/server/import/entities';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

async function expectNoSidewaysScroll(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		)
	).toBeLessThanOrEqual(0);
}

test('manages a season, a competition and a duplicate team', async ({ page }) => {
	const violations = watchForCspViolations(page);
	await logIn(page, await createOwner());
	const main = page.getByRole('main');

	await page.getByRole('link', { name: 'Beheer' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Seizoenen' })).toBeVisible();
	const create = page.locator('form[action="?/aanmaken"]');
	await create.getByLabel('Seizoen', { exact: true }).fill('2040-2041');
	await create.getByRole('button', { name: 'Seizoen toevoegen' }).click();
	await expect(main.getByRole('status')).toHaveText('Opgeslagen.');
	await expectNoSidewaysScroll(page);

	await main.getByRole('link', { name: 'Competities' }).click();
	const form = page.locator('form[action="?/aanmaken"]');
	await form.getByRole('button', { name: 'Competitie toevoegen' }).click();
	await expect(form.getByText('Vul dit veld in.')).toBeVisible();
	await form.getByLabel('Naam').fill('Heren Beheerklasse');
	await form.getByLabel('Seizoen').selectOption({ label: '2040-2041' });
	await form.getByRole('button', { name: 'Competitie toevoegen' }).click();
	await expect(main.getByRole('status')).toHaveText('De competitie is toegevoegd.');
	await expectNoSidewaysScroll(page);

	await page.goto('/wedstrijden/nieuw');
	await expect(page.locator('datalist option[value="Heren Beheerklasse"]')).toHaveCount(1);

	await page.goto('/seizoenen');
	const rollover = page.locator('form[action="?/overnemen"]');
	await rollover.getByLabel('Van seizoen').selectOption({ label: '2040-2041' });
	await rollover.getByLabel('Naar seizoen').fill('2041-2042');
	await rollover.getByRole('button', { name: 'Overnemen' }).click();
	await expect(main.getByRole('status')).toHaveText('Overgenomen competities: 1.');

	const db = openDatabase(process.env.DATABASE_PATH!);
	const now = new Date().toISOString();
	const source = createTeam(db, 'Beheerveld Een', now).id;
	const target = createTeam(db, 'HC Beheerveld H1', now).id;
	db.$client.close();
	await page.goto('/teams');
	await page.getByLabel('Dubbele naam (verdwijnt)').selectOption(source);
	await page.getByLabel('Naam die blijft').selectOption(target);
	await page.getByRole('button', { name: 'Bekijk wat er verandert' }).click();
	await expect(main.getByText('Beheerveld Een gaat op in HC Beheerveld H1.')).toBeVisible();
	await expectNoSidewaysScroll(page);
	await page.getByRole('button', { name: 'Samenvoegen bevestigen' }).click();
	await expect(main.getByRole('status')).toHaveText('Samengevoegd. Gewijzigde wedstrijden: 0.');
	await expect(main.getByText('Ook bekend als: Beheerveld Een')).toBeVisible();

	expect(violations).toEqual([]);
});
