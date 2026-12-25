// Feedback notes on the production build at 390x844: a note without a grade, its line breaks, HTML
// shown as text, a correction with its history, and a tournament note. All names are fictional.

import { openDatabase } from '../../src/lib/server/db/client';
import { createMatch } from '../../src/lib/server/db/matches';
import { findOrCreateCompetition, findOrCreateSeason } from '../../src/lib/server/import/entities';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

const SOURCES = ['Zelf', 'Collega', 'Scheidsrechterscoach', 'Thuisploeg', 'Uitploeg'];

function internationalMatch(): string {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		const now = new Date().toISOString();
		const seasonId = findOrCreateSeason(db, '2025-2026', now);
		return createMatch(db, {
			source: 'refassist_pdf',
			seasonId,
			scope: 'international',
			status: 'played',
			matchDate: '2025-09-12',
			competitionId: findOrCreateCompetition(db, 'Notitie Cup', seasonId, now, 'international')
		}).id;
	} finally {
		db.$client.close();
	}
}

test('writes, shows and corrects feedback notes', async ({ page }) => {
	const violations = watchForCspViolations(page);
	await logIn(page, await createOwner());
	const save = page.getByRole('button', { name: 'Opslaan', exact: true });

	await page.goto('/wedstrijden/nieuw');
	await expect(save).toBeEnabled();
	await page.getByRole('radio', { name: 'Nationaal', exact: true }).check();
	await page.getByLabel('Thuisteam').fill('HC Notitie H1');
	await page.getByLabel('Uitteam').fill('HC Kantlijn H1');
	// Every source has its own labelled, multi-line note field.
	for (const source of SOURCES) {
		await page.locator('summary', { hasText: source }).click();
		const field = page.getByRole('textbox', { name: `Feedbacknotitie ${source}` });
		await expect(field).toBeVisible();
		expect(await field.evaluate((element) => element.tagName)).toBe('TEXTAREA');
	}
	await page
		.getByRole('textbox', { name: 'Feedbacknotitie Zelf' })
		.fill('Eerste regel\n<script>alert(1)</script>');
	const id = await page.locator('input[name="id"]').inputValue();
	await save.click();
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${id}`);

	await page.goto(`/wedstrijden/${id}`);
	await expect(page.locator('p.note')).toHaveText('Eerste regel\n<script>alert(1)</script>', {
		useInnerText: true
	});
	await expect(page.getByText('Er zijn nog geen cijfers.')).toBeVisible();

	await page.getByRole('main').getByRole('link', { name: 'Bewerken', exact: true }).click();
	await expect(save).toBeEnabled();
	for (const source of SOURCES) {
		await page.locator('summary', { hasText: source }).click();
		await expect(page.getByRole('textbox', { name: `Feedbacknotitie ${source}` })).toBeVisible();
	}
	await page.getByRole('textbox', { name: 'Feedbacknotitie Zelf' }).fill('Verbeterd');
	await save.click();
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${id}`);
	await page.goto(`/wedstrijden/${id}`);
	await expect(page.locator('p.note')).toHaveText('Verbeterd');
	await expect(page.getByRole('cell', { name: /Eerste regel/ }).first()).toBeVisible();

	// Made straight in the database, not by hand: a manual international match would become the
	// default of the new-match form that other specs run against.
	const tournamentMatch = internationalMatch();
	await page.goto(`/wedstrijden/${tournamentMatch}/bewerken`);
	await expect(save).toBeEnabled();
	await page.getByLabel('Feedbacknotitie over het toernooi').fill('Zonder cijfer');
	await save.click();
	await expect(page).toHaveURL(`/wedstrijden?opgeslagen=${tournamentMatch}`);
	await page.goto(`/wedstrijden/${tournamentMatch}`);
	await expect(page.locator('p.note')).toHaveText('Zonder cijfer');
	expect(violations).toEqual([]);
});
