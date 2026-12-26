// The tournament report import in a real browser on the production build: upload a report built in
// code, read the preview at phone width, leave one match out, confirm, open a match and undo. Every
// name is fictional. The e2e database is shared with the other specs, so this one lives in its own
// season (2012/2013) with its own tournament.

import AxeBuilder from '@axe-core/playwright';
import { openDatabase } from '../../src/lib/server/db/client';
import { createMatch } from '../../src/lib/server/db/matches';
import { findOrCreateCompetition, findOrCreateSeason } from '../../src/lib/server/import/entities';
import { buildReportPdf, NOTE_TEXT, REPORT_ROWS } from '../helpers/report-pdf';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

/** The international matches of one tournament as the Excel import leaves them: without a date. */
function seedMatches(): { dated: string; skipped: string } {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		const now = new Date().toISOString();
		const seasonId = findOrCreateSeason(db, '2012-2013', now);
		const competitionId = findOrCreateCompetition(db, 'Report Cup', seasonId, now, 'international');
		const add = (homeCountry: string, awayCountry: string, category: string) =>
			createMatch(db, {
				seasonId,
				competitionId,
				scope: 'international',
				category,
				homeCountry,
				awayCountry,
				source: 'excel'
			}).id;
		return {
			dated: add('Germany', 'France', 'Womens O50'),
			skipped: add('Ireland', 'Scotland', 'Mens O50')
		};
	} finally {
		db.$client.close();
	}
}

const report = () =>
	buildReportPdf({
		rows: [REPORT_ROWS[0], REPORT_ROWS[4]].map((row) => ({
			...row,
			when: row.when.replace('2019', '2013')
		}))
	});

test('imports a tournament report: preview, a match left out, confirm, undo', async ({ page }) => {
	const violations = watchForCspViolations(page);
	const owner = await createOwner();
	const matches = seedMatches();
	await logIn(page, owner);

	await page.goto('/importeren');
	await page.getByRole('link', { name: 'Toernooirapport importeren' }).click();
	await expect(page).toHaveURL('/importeren/toernooirapport');
	await page.getByLabel('PDF-rapport').setInputFiles({
		name: 'rapport.pdf',
		mimeType: 'application/pdf',
		buffer: report()
	});
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();

	await expect(page).toHaveURL(/\/importeren\/toernooirapport\/[0-9a-f-]{36}$/);
	await expect(page.getByText('Dit is een voorbeeld. Er is nog niets opgeslagen.')).toBeVisible();
	const totals = page.getByRole('region', { name: 'Samenvatting' });
	await expect(totals).toContainText(/Datums ingevuld\s*2(?!\d)/);
	await expect(
		page.getByText('Wordt ingevuld: datum 19-07-2013, starttijd 10:20, uitslag 4 - 1.')
	).toBeVisible();

	// Usable on a phone: nothing sticks out sideways, and the automated accessibility rules pass.
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	const { violations: accessibility } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(accessibility).toEqual([]);
	await page.screenshot({ path: test.info().outputPath('preview.png'), fullPage: true });

	await page.getByLabel(/Wedstrijd in de app \(.*IRL – SCO\)/).selectOption({
		label: 'Niet importeren'
	});
	await page.getByRole('button', { name: 'Voorbeeld verversen' }).click();
	await expect(page).toHaveURL(/koppeling\.[0-9a-f]{12}=geen/);
	await expect(totals).toContainText(/Datums ingevuld\s*1(?!\d)/);

	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Deze import is uitgevoerd.')).toBeVisible();
	const run = page.url();

	// The first list on a match page holds its facts; the history below keeps every old value.
	const facts = page.locator('main dl').first();
	await page.goto(`/wedstrijden/${matches.dated}`);
	await expect(facts).toContainText('19-07-2013');
	await expect(page.getByText('A pleasure to work with.').first()).toContainText(
		NOTE_TEXT.slice(0, 40)
	);
	// The match left out keeps no date, but it is of the same tournament and gets the feedback.
	await page.goto(`/wedstrijden/${matches.skipped}`);
	await expect(page.getByText('A pleasure to work with.').first()).toBeVisible();

	await page.goto(run);
	await page.getByRole('button', { name: 'Import ongedaan maken' }).click();
	await expect(page.getByText('De import is ongedaan gemaakt.')).toBeVisible();
	await page.goto(`/wedstrijden/${matches.dated}`);
	await expect(facts).not.toContainText('19-07-2013');

	expect(violations).toEqual([]);
});
