// The statistics page on the production build at 390px: filtering through the address, following a
// number to its matches, sorting and showing all by keyboard, and the club toggle. The matches are
// seeded in a season of their own with a source other than 'manual'. Every name is fictional.

import type { Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { createMatch, setGrade, setNote } from '../../src/lib/server/db/matches';
import { uuidv7 } from '../../src/lib/uuid';
import { rawInsert } from '../helpers/test-db';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

/** Twelve teams of one club against one opponent. */
function seed() {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		const tag = uuidv7().slice(-8);
		const sqlite = db.$client;
		// A season of this test's own: the label is unique and only has to look like a season.
		const year = 1000 + Math.floor(Math.random() * 800);
		const seasonId = rawInsert(sqlite, 'season', { label: `${year}-${year + 1}` });
		const club = `HC Cijfer ${tag}`;
		const opponent = rawInsert(sqlite, 'team', { name: `HC Tegen ${tag} H1` });
		for (let index = 1; index <= 12; index += 1) {
			const home = rawInsert(sqlite, 'team', { name: `${club} H${index}`, club_name: club });
			createMatch(db, {
				seasonId,
				scope: 'national',
				source: 'excel',
				externalId: `e2e-stats-${tag}-${index}`,
				homeTeamId: home,
				awayTeamId: opponent,
				homeScore: 2,
				awayScore: 1,
				cardsGreen: 1,
				cardsYellow: 0,
				cardsRed: 0
			});
		}
		return { seasonId, club };
	} finally {
		db.$client.close();
	}
}

async function expectNoSidewaysScroll(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		)
	).toBeLessThanOrEqual(0);
}

test('filters, follows a number to its matches, sorts and groups by club', async ({ page }) => {
	const violations = watchForCspViolations(page);
	const seeded = seed();
	await logIn(page, await createOwner());

	await page.getByRole('link', { name: 'Statistieken' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Statistieken' })).toBeVisible();
	await page.locator('summary', { hasText: 'Filters' }).click();
	await page.getByLabel('Seizoen', { exact: true }).selectOption(seeded.seasonId);
	await page.getByRole('button', { name: 'Toepassen' }).click();
	await expect(page).toHaveURL(new RegExp(`seizoen=${seeded.seasonId}`));
	await page.reload();
	await expect(page.getByLabel('Seizoen', { exact: true })).toHaveValue(seeded.seasonId);
	await expect(page.getByRole('status')).toContainText('12');
	await expectNoSidewaysScroll(page);

	const teams = page.getByRole('table', { name: 'Wedstrijden per team' });
	// The chart draws ten bars and says so; the heatmap holds the as-played count in its cell.
	await expect(page.getByText('De grafiek toont de eerste 10').first()).toBeVisible();
	await expect(page.getByRole('link', { name: '2-1: 12' })).toHaveText('12');
	// Thirteen teams: the first ten, then all of them, by keyboard. Equal counts share a rank.
	await expect(teams.getByRole('cell', { name: '2 (gedeeld)' }).first()).toBeVisible();
	await expect(teams.locator('tbody tr:visible')).toHaveCount(10);
	await page.getByRole('button', { name: 'Toon alles (13)' }).first().press('Enter');
	await expect(teams.locator('tbody tr:visible')).toHaveCount(13);
	const column = teams.getByRole('columnheader', { name: 'Team' });
	await column.getByRole('button').press('Enter');
	await expect(column).toHaveAttribute('aria-sort', 'ascending');
	await column.getByRole('button').press('Enter');
	await expect(column).toHaveAttribute('aria-sort', 'descending');
	// Descending by name: the opponent ('HC Tegen') comes before the club's own teams.
	await expect(teams.locator('tbody th').first()).toContainText('HC Tegen');

	await page.getByRole('link', { name: 'Groeperen per club' }).click();
	await expect(page).toHaveURL(/club=1/);
	const clubs = page.getByRole('table', { name: 'Wedstrijden per club' });
	const row = clubs.getByRole('row', { name: new RegExp(seeded.club) });
	await expect(row).toBeVisible();

	await row.getByRole('link', { name: '12' }).first().click();
	await expect(page).toHaveURL(/\/wedstrijden\?selectie=1/);
	await expect(page.getByText('Selectie uit de statistieken.')).toBeVisible();
	await expect(page.locator('tbody tr')).toHaveCount(12);
	await page.getByLabel('Sorteren op').selectOption('competitie');
	await page.getByRole('button', { name: 'Toepassen' }).click();
	await expect(page).toHaveURL(/sorteer=competitie/);
	await expect(page.locator('tbody tr')).toHaveCount(12);
	await expectNoSidewaysScroll(page);
	await page.getByRole('link', { name: 'Terug naar de statistieken' }).click();
	await expect(page).toHaveURL(new RegExp(`/statistieken\\?seizoen=${seeded.seasonId}`));
	await expectNoSidewaysScroll(page);
	expect(violations).toEqual([]);
});

/** Matches with everything statistics 7 to 21 read, in a season of their own. */
function seedDetails() {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		const tag = uuidv7().slice(-8);
		const sqlite = db.$client;
		const year = 2000 + Math.floor(Math.random() * 800);
		const seasonId = rawInsert(sqlite, 'season', { label: `${year}-${year + 1}` });
		const partner = `Collega Proef ${tag}`;
		const partnerId = rawInsert(sqlite, 'person', {
			display_name: partner,
			normalized_name: partner.toLowerCase()
		});
		const venueId = rawInsert(sqlite, 'venue', { name: `Sportcentrum Proefpolder ${tag}` });
		const home = rawInsert(sqlite, 'team', { name: `HC Lange Verenigingsnaam ${tag} JO14-1` });
		const away = rawInsert(sqlite, 'team', { name: `HC Tegenstander ${tag} JO14-2` });
		for (let index = 1; index <= 12; index += 1) {
			const date = `2025-09-${String(index).padStart(2, '0')}`;
			const match = createMatch(db, {
				seasonId,
				scope: 'national',
				source: 'excel',
				externalId: `e2e-stats-detail-${tag}-${index}`,
				matchDate: date,
				kickoffAt: `${date}T12:30:00.000Z`,
				venueId,
				hallOrPitch: 'Veld 1',
				homeTeamId: home,
				awayTeamId: away,
				homeScore: index % 4,
				awayScore: 1,
				partnerId,
				cardsGreen: 1,
				cardsYellow: 0,
				cardsRed: 0
			});
			const items = {
				wedstrijdmanagement: 4,
				toepassing_spelregels: 3,
				persoonlijkheid: 4,
				samenwerken: 5
			};
			setGrade(db, match.id, {
				source: 'self',
				score10: 8,
				formVersion: 'v2_1to5',
				itemScores: items
			});
			setGrade(db, match.id, {
				source: 'coach',
				score10: 7,
				formVersion: 'v2_1to5',
				itemScores: { ...items, positionering: 3 },
				authorName: `Coach Proef ${tag}`
			});
			setNote(db, match.id, {
				source: 'coach',
				body: `Opmerking ${index} over de positie`,
				authorName: `Coach Proef ${tag}`
			});
		}
		return { seasonId, partner };
	} finally {
		db.$client.close();
	}
}

test('walks the other statistics pages, searches feedback and opens a colleague', async ({
	page
}) => {
	const violations = watchForCspViolations(page);
	const seeded = seedDetails();
	await logIn(page, await createOwner());

	await page.goto(`/statistieken?seizoen=${seeded.seasonId}`);
	const views = page.getByRole('navigation', { name: 'Onderdelen van de statistieken' });
	for (const [link, heading] of [
		['Ontwikkeling', 'Onderdelen van het formulier'],
		['Feedback', 'Feedback'],
		['Wedstrijdbeeld', 'Belasting en ritme'],
		['Coaches', 'Scheidsrechterscoaches'],
		['Internationaal', 'Internationaal'],
		['Compleetheid', 'Compleetheid van de feedback']
	]) {
		await views.getByRole('link', { name: link }).click();
		await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`seizoen=${seeded.seasonId}`));
		await expectNoSidewaysScroll(page);
	}

	await views.getByRole('link', { name: 'Feedback' }).click();
	const notes = page.getByRole('list', { name: 'Opmerkingen, nieuwste eerst' });
	await expect(notes.locator('li:visible')).toHaveCount(10);
	await page.getByRole('button', { name: 'Toon alles (12)' }).click();
	await expect(notes.locator('li:visible')).toHaveCount(12);
	await page.getByLabel('Zoek in de tekst').fill('opmerking 12');
	await page.getByRole('button', { name: 'Zoeken' }).click();
	await expect(page).toHaveURL(/zoek=opmerking\+12/);
	await expect(page).toHaveURL(new RegExp(`seizoen=${seeded.seasonId}`));
	await expect(notes.locator('li')).toHaveCount(1);
	await page.getByRole('main').getByRole('link', { name: '1', exact: true }).click();
	await expect(page).toHaveURL(/\/wedstrijden\?selectie=1.*notitiezoek=/);
	await expect(page.locator('tbody tr')).toHaveCount(1);

	await page.goto(`/statistieken?seizoen=${seeded.seasonId}`);
	await page
		.getByRole('table', { name: 'Wedstrijden per collega' })
		.getByRole('link', { name: seeded.partner })
		.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Met ${seeded.partner}`);
	const together = page.getByRole('table', { name: 'Wedstrijden samen' });
	await expect(together.locator('tbody tr:visible')).toHaveCount(10);
	await expectNoSidewaysScroll(page);
	await page.getByRole('status').getByRole('link', { name: '12' }).click();
	await expect(page.locator('tbody tr')).toHaveCount(12);
	expect(violations).toEqual([]);
});
