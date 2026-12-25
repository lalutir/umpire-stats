// The season report on the production build: choosing what goes in it at 390px, then the print
// layout on A4. Seeded in a season of its own; the database is shared, so it asserts on its own
// data only. Every name is fictional.

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { createFeedbackEntry, setPointStatus } from '../../src/lib/server/db/feedback-entries';
import { createMatch, setGrade, setNote } from '../../src/lib/server/db/matches';
import { uuidv7 } from '../../src/lib/uuid';
import { rawInsert } from '../helpers/test-db';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

function seed() {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		const tag = uuidv7().slice(-8);
		const year = 1800 + Math.floor(Math.random() * 150);
		const season = `${year}-${year + 1}`;
		const seasonId = rawInsert(db.$client, 'season', { label: season });
		const competitionId = rawInsert(db.$client, 'competition', {
			name: `Heren - Testklasse ${tag}`,
			scope: 'national',
			season_id: seasonId
		});
		const { id } = createMatch(db, {
			seasonId,
			scope: 'national',
			source: 'excel',
			externalId: `e2e-report-${tag}`,
			competitionId,
			matchDate: `${year}-09-12`,
			discipline: 'outdoor',
			cardsGreen: 2,
			cardsYellow: 1,
			cardsRed: 0
		});
		setGrade(db, id, { source: 'coach', score10: 7, authorName: `Coachnaam ${tag}` });
		setNote(db, id, { source: 'coach', body: `Citaat ${tag}`, authorName: `Coachnaam ${tag}` });
		const entryId = uuidv7();
		createFeedbackEntry(db, entryId, {
			entryDate: `${year}-09-13`,
			fromKind: 'coach',
			fromName: `Afzender ${tag}`,
			type: 'tip',
			item: null,
			matchId: id,
			text: `Punttekst ${tag}`
		});
		setPointStatus(db, entryId, 'open');
		return { tag, season, seasonId };
	} finally {
		db.$client.close();
	}
}

const overflow = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('chooses what the report holds; quotes and names are off', async ({ page }) => {
	const violations = watchForCspViolations(page);
	const { tag, season, seasonId } = seed();
	await logIn(page, await createOwner());

	await page.getByRole('link', { name: 'Statistieken' }).click();
	await page.getByRole('link', { name: 'Seizoensverslag om af te drukken' }).click();
	await page.getByLabel('Seizoen', { exact: true }).selectOption(seasonId);
	await page.getByRole('button', { name: 'Verslag bijwerken' }).click();
	await expect(page).toHaveURL(new RegExp(`/seizoensverslag\\?.*seizoen=${seasonId}`));
	const heading = `Seizoensverslag ${season}`;
	await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
	await expect(page).toHaveTitle(heading);
	await expect(page.getByText('Gespeelde wedstrijden in dit verslag: 1')).toBeVisible();
	await expect(page.getByText('onofficiële overzicht')).toBeVisible();
	expect(await page.locator('main').innerText()).not.toContain('KNHB');
	for (const hidden of [
		`Citaat ${tag}`,
		`Coachnaam ${tag}`,
		`Afzender ${tag}`,
		`Punttekst ${tag}`
	]) {
		expect(await page.content(), hidden).not.toContain(hidden);
	}
	const { violations: axe } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(axe.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
	expect(await overflow(page)).toBeLessThanOrEqual(0);

	await page.getByRole('checkbox', { name: 'Feedback letterlijk citeren' }).check();
	await page.getByRole('checkbox', { name: /^Namen van coaches/ }).check();
	await page.getByRole('checkbox', { name: 'Kaarten', exact: true }).uncheck();
	// Not applied yet: the button would print the previous choices.
	await expect(page.getByRole('button', { name: 'Afdrukken' })).toBeDisabled();
	await expect(page.getByRole('status').filter({ hasText: 'nog niet verwerkt' })).toBeVisible();
	await page.getByRole('button', { name: 'Verslag bijwerken' }).click();
	await expect(page).toHaveURL(/namen=1/);
	await expect(page.getByRole('button', { name: 'Afdrukken' })).toBeEnabled();
	const report = page.locator('article');
	await expect(report.getByText(`Citaat ${tag}`)).toBeVisible();
	await expect(report.getByText(`Coachnaam ${tag}`)).toBeVisible();
	await expect(report.getByText(`Punttekst ${tag}`).first()).toBeVisible();
	await expect(report.getByRole('heading', { name: 'Kaarten', exact: true })).toHaveCount(0);
	await expect(report.getByRole('heading', { name: 'Cijfers', exact: true })).toBeVisible();
	expect(violations).toEqual([]);
});

test('prints only the report, on A4', async ({ page }) => {
	const { seasonId } = seed();
	await logIn(page, await createOwner());
	// 180 mm: the width of A4 between its margins.
	await page.setViewportSize({ width: 680, height: 960 });
	await page.goto(`/seizoensverslag?seizoen=${seasonId}&citaten=1`);
	const print = page.getByRole('button', { name: 'Afdrukken' });
	await expect(print).toBeVisible();
	// The notice after logging out without a connection, a direct child of the content wrapper.
	await page.evaluate(() => {
		const notice = document.createElement('p');
		notice.className = 'notice';
		notice.id = 'test-notice';
		notice.textContent = 'x';
		document.querySelector('.main')!.prepend(notice);
	});

	await page.emulateMedia({ media: 'print' });
	for (const hidden of [
		page.locator('header'),
		page.locator('form').first(),
		page.locator('.no-print'),
		page.locator('#test-notice'),
		page.locator('.offline'),
		print
	]) {
		await expect(hidden).toBeHidden();
	}
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	const bar = await page.locator('article rect.bar').first().boundingBox();
	expect(bar!.width).toBeGreaterThan(0);
	expect(await overflow(page)).toBeLessThanOrEqual(0);
	// No table is wider than the paper, and none hides a part in a scroll box.
	const clipped = await page
		.locator('article table')
		.evaluateAll((tables) =>
			tables
				.filter((table) => table.getBoundingClientRect().right > window.innerWidth + 0.5)
				.map((table) => table.querySelector('caption')!.textContent)
		);
	expect(clipped).toEqual([]);
	await expect(page.locator('article h2').first()).toHaveCSS('break-after', 'avoid');
	await expect(page.locator('article tbody tr').first()).toHaveCSS('break-inside', 'avoid');

	const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
	const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf);
	expect(Math.round(Number(box![1]))).toBeGreaterThanOrEqual(594);
	expect(Math.round(Number(box![1]))).toBeLessThanOrEqual(596);
	expect(Math.round(Number(box![2]))).toBeGreaterThanOrEqual(841);
	expect(Math.round(Number(box![2]))).toBeLessThanOrEqual(843);
	expect(pdf.length).toBeGreaterThan(5000);
});

test('the link from the statistics carries only what the report knows', async ({ page }) => {
	const { season, seasonId } = seed();
	await logIn(page, await createOwner());
	const year = season.slice(0, 4);
	const link = page.getByRole('link', { name: 'Seizoensverslag om af te drukken' });
	const hint = page.getByText('Het verslag neemt niveau en leeftijdsgroep niet over.');
	const chosen = `seizoen=${seasonId}&discipline=veld&van=${year}-09-01&tot=${year}-09-30`;

	await page.goto(`/statistieken?${chosen}`);
	await expect(link).toHaveAttribute('href', new RegExp(`seizoensverslag\\?${chosen}$`));
	await expect(hint).toHaveCount(0);

	await page.goto(`/statistieken?${chosen}&niveau=landelijk`);
	await expect(hint).toBeVisible();
	await expect(link).not.toHaveAttribute('href', /niveau/);
	await link.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Seizoensverslag ${season}`);
});
