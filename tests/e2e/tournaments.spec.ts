// Tournaments on the production build at 390x844: create one with a day, link a match to it from
// the match form, open its page. Every name is fictional.

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { findOrCreateSeason } from '../../src/lib/server/import/entities';
import { buildFormPdf } from '../helpers/refassist-pdf';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

async function expectUsable(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		)
	).toBeLessThanOrEqual(0);
	const results = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(results.violations).toEqual([]);
}

test('creates a tournament, links a match and opens its page', async ({ page }) => {
	const violations = watchForCspViolations(page);
	await logIn(page, await createOwner());
	const main = page.getByRole('main');
	const name = `NK Proeftoernooi ${Date.now()}`;
	// the database is shared, so the season is one no other test uses
	const season = '2033-2034';
	const db = openDatabase(process.env.DATABASE_PATH!);
	findOrCreateSeason(db, season, new Date().toISOString());
	db.$client.close();

	await page.getByRole('link', { name: 'Toernooien' }).click();
	const create = page.locator('form[action="?/aanmaken"]');
	await create.getByLabel('Naam').fill(name);
	await create.getByLabel('Seizoen').selectOption({ label: season });
	await create.getByRole('button').click();
	await expectUsable(page);

	await page.goto('/wedstrijden/nieuw');
	await page.getByLabel('Datum', { exact: true }).fill('2033-09-10');
	await page.getByLabel('Gekoppeld toernooi').selectOption({ label: name });
	await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
	await expect(page).not.toHaveURL(/nieuw/);

	await page.goto('/toernooien');
	await main.getByRole('link', { name }).click();
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
	await expectUsable(page);

	await page.goto('/toernooien/voorstellen');
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expectUsable(page);

	// Another season while the date is being changed does not drop the chosen tournament.
	const linked = () => {
		const db = openDatabase(process.env.DATABASE_PATH!);
		const row = db.$client
			.prepare(
				'select m.id, m.tournament_id as tournamentId from match m join tournament t on t.name = ? where m.match_date = ?'
			)
			.get(name, '2033-09-10') as { id: string; tournamentId: string | null } | undefined;
		db.$client.close();
		return row;
	};
	await expect.poll(() => linked()?.tournamentId).toBeTruthy();
	const before = linked()!;
	await page.goto(`/wedstrijden/${before.id}/bewerken`);
	const date = page.getByLabel('Datum', { exact: true });
	const select = page.getByLabel('Gekoppeld toernooi');
	await expect(select).toHaveValue(before.tournamentId!);
	await date.fill('2034-09-10');
	await expect(select).toHaveValue('');
	await date.fill('2033-09-10');
	await expect(select).toHaveValue(before.tournamentId!);
	await page.getByLabel('Notities', { exact: true }).fill('Fictieve notitie');
	await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
	await expect(page).not.toHaveURL(/bewerken/);
	expect(linked()?.tournamentId).toBe(before.tournamentId);
	expect(violations).toEqual([]);
});

test('shows the suggestion in a PDF preview and writes what was confirmed', async ({ page }) => {
	const violations = watchForCspViolations(page);
	await logIn(page, await createOwner());
	const main = page.getByRole('main');
	// a date and a name no other test uses
	const name = `NK Proefvoorstel ${Date.now()}`;
	const bytes = buildFormPdf({
		kind: 'self',
		template: 'T2',
		author: 'Test Umpire',
		people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' },
		start: '12-09-2035 10:30',
		home: 'Proef Toernooi JO14-1',
		away: 'Test Toernooi JO14-1',
		klasse: 'NK Jongens O14'
	});

	await page.goto('/importeren');
	await page
		.getByLabel('PDF-bestanden')
		.setInputFiles([{ name: 'nk.pdf', mimeType: 'application/pdf', buffer: bytes }]);
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();
	await expect(page.getByLabel(/^Toernooi voor/)).toHaveValue('new');
	await expectUsable(page);

	await page.getByLabel('Naam van het nieuwe toernooi').fill(name);
	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();

	await page.goto('/toernooien');
	await main.getByRole('link', { name }).click();
	await expect(main).toContainText('12-09-2035');
	await expect(main).toContainText('Proef Toernooi JO14-1');
	await expectUsable(page);
	expect(violations).toEqual([]);
});
