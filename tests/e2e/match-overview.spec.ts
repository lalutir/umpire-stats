// The match overview and detail page on the production build: filtering through the address,
// history, restoring a version, delete and undelete, and both layouts. The match is seeded through
// the repository with a source other than 'manual', in a season of its own, so it never changes the
// defaults other specs see. Every name is fictional.

import type { Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { createMatch, updateMatch } from '../../src/lib/server/db/matches';
import { uuidv7 } from '../../src/lib/uuid';
import { rawInsert } from '../helpers/test-db';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

function seed() {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		const tag = uuidv7().slice(-8);
		const sqlite = db.$client;
		const existing = sqlite.prepare("SELECT id FROM season WHERE label = '2019-2020'").get() as
			{ id: string } | undefined;
		const seasonId = existing?.id ?? rawInsert(sqlite, 'season', { label: '2019-2020' });
		const home = `HC Overzicht ${tag} H1`;
		const teamId = rawInsert(sqlite, 'team', { name: home });
		const { id } = createMatch(db, {
			seasonId,
			scope: 'national',
			source: 'excel',
			externalId: `e2e-overview-${tag}`,
			matchDate: '2019-10-05',
			homeTeamId: teamId,
			cardsGreen: 0,
			cardsYellow: 0,
			cardsRed: 0,
			notes: 'Eerste notitie'
		});
		updateMatch(db, id, { notes: 'Tweede notitie' });
		return { id, teamId, home };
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

test('filters by address, then restores, deletes and puts back a match', async ({ page }) => {
	const violations = watchForCspViolations(page);
	const seeded = seed();
	await logIn(page, await createOwner());

	await page.goto('/wedstrijden');
	await page.locator('summary', { hasText: 'Filteren en sorteren' }).click();
	await page.getByLabel('Team (thuis of uit)').selectOption(seeded.teamId);
	await page.getByRole('button', { name: 'Toepassen' }).click();
	await expect(page).toHaveURL(new RegExp(`team=${seeded.teamId}`));
	await page.reload();
	await expect(page.getByLabel('Team (thuis of uit)')).toHaveValue(seeded.teamId);
	await expect(page.locator('tbody tr')).toHaveCount(1);
	await expect(page.getByRole('columnheader', { name: 'Niveau' })).toBeHidden();
	await expectNoSidewaysScroll(page);

	// Picking a sort without a direction gives that sort its own: names run from A to Z.
	await page.getByLabel('Sorteren op').selectOption('collega');
	await page.getByRole('button', { name: 'Toepassen' }).click();
	await expect(page).toHaveURL(/sorteer=collega&richting=(&|#|$)/);
	await expect(page.locator('tbody tr')).toHaveCount(1);

	await page.getByRole('link', { name: 'Filters wissen' }).click();
	await expect(page).toHaveURL('/wedstrijden');
	await page.locator('summary', { hasText: 'Filteren en sorteren' }).click();
	await expect(page.getByLabel('Team (thuis of uit)')).toHaveValue('');

	await page.goto(`/wedstrijden/${seeded.id}`);
	await expect(page.getByRole('heading', { level: 1 })).toContainText(seeded.home);
	const second = page.getByRole('table', { name: 'Wijzigingen in versie 2' });
	await expect(second).toContainText('Eerste notitie');
	await expect(second).toContainText('Tweede notitie');
	await expectNoSidewaysScroll(page);
	await page.locator('summary', { hasText: 'Deze versie herstellen' }).click();
	await page.getByRole('button', { name: 'Versie 1 herstellen' }).click();
	await expect(page.getByRole('status')).toContainText('De eerdere versie is hersteld.');
	await expect(page.getByRole('heading', { name: 'Versie 3: Hersteld' })).toBeVisible();

	await page.locator('summary', { hasText: 'Verwijderen' }).click();
	await page.getByRole('button', { name: 'Wedstrijd verwijderen' }).click();
	await expect(page.getByRole('status')).toContainText('De wedstrijd is verwijderd.');
	await page.goto(`/wedstrijden?team=${seeded.teamId}`);
	await expect(page.getByRole('link', { name: new RegExp(seeded.home) })).toHaveCount(0);
	await page.goto(`/wedstrijden?team=${seeded.teamId}&verwijderd=1`);
	await page.getByRole('link', { name: new RegExp(seeded.home) }).click();
	await page.getByRole('button', { name: 'Wedstrijd terugzetten' }).click();
	await expect(page.getByRole('status')).toContainText('De wedstrijd is teruggezet.');
	expect(violations).toEqual([]);
});

test('shows more columns on a wide screen', async ({ page }) => {
	const seeded = seed();
	await logIn(page, await createOwner());
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/wedstrijden?team=${seeded.teamId}`);
	await expect(page.getByRole('columnheader', { name: 'Niveau' })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'Collega' })).toBeVisible();
	await expectNoSidewaysScroll(page);
});
