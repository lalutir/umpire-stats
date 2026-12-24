// The new-match flow on the production build at 390x844: the main path, save and add another, a
// post delivered twice, completing a scheduled match with item grades, the tournament grade, and
// refusals by the browser and by the server. Every name is fictional. The tests run one after
// another, because the defaults of a new match come from the match entered last.

import type { Page } from '@playwright/test';
import { openDatabase } from '../../src/lib/server/db/client';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

test.describe.configure({ mode: 'serial' });

function query<T = Record<string, unknown>>(sql: string, ...values: unknown[]): T[] {
	const db = openDatabase(process.env.DATABASE_PATH!);
	try {
		return db.$client.prepare(sql).all(...values) as T[];
	} finally {
		db.$client.close();
	}
}

const matchesWithHome = (home: string) =>
	query<Record<string, unknown>>(
		'SELECT m.* FROM match m JOIN team t ON t.id = m.home_team_id WHERE t.name = ?',
		home
	);

const saveButton = (page: Page) => page.getByRole('button', { name: 'Opslaan', exact: true });
const addAnother = (page: Page) => page.getByRole('button', { name: 'Opslaan en nog een' });

/** The form is ready (hydrated, with its match id) when the save button is enabled. */
async function openNew(page: Page) {
	await page.goto('/wedstrijden/nieuw');
	await expect(saveButton(page)).toBeEnabled();
}

/** The list links to the match; its page links to the form. */
async function openEditFromList(page: Page, name: RegExp) {
	await page.getByRole('link', { name }).click();
	await page.getByRole('main').getByRole('link', { name: 'Bewerken', exact: true }).click();
	await expect(saveButton(page)).toBeEnabled();
}

async function expectNoSidewaysScroll(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		)
	).toBeLessThanOrEqual(0);
}

async function signIn(page: Page) {
	const violations = watchForCspViolations(page);
	await logIn(page, await createOwner());
	return violations;
}

test('logs a match with only teams and partner, then another one', async ({ page }) => {
	const violations = await signIn(page);
	await page.getByRole('main').getByRole('link', { name: 'Nieuwe wedstrijd' }).click();
	await expect(saveButton(page)).toBeEnabled();
	await expect(page.getByRole('radio', { name: 'Nationaal', exact: true })).toBeChecked();
	await expect(page.getByRole('radio', { name: 'Gespeeld' })).toBeChecked();
	await expect(page.getByLabel('Datum')).not.toHaveValue('');
	await expect(page.getByLabel('Groene kaarten', { exact: true })).toHaveValue('0');
	await expectNoSidewaysScroll(page);
	for (const target of await page.locator('form .button, form .choice, summary').all()) {
		if (await target.isVisible()) {
			expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		}
	}

	await page.getByLabel('Thuisteam').fill('HC Proefveld H1');
	await page.getByLabel('Uitteam').fill('HC Testduin H1');
	await page.getByLabel('Collega-scheidsrechter').fill('Zoë Voorbeeld');
	const firstId = await page.locator('input[name="id"]').inputValue();
	expect(firstId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	await addAnother(page).click();

	await expect(page).toHaveURL(`/wedstrijden/nieuw?opgeslagen=${firstId}`);
	await expect(page.getByRole('status').first()).toContainText('De wedstrijd is opgeslagen.');
	await expect(saveButton(page)).toBeEnabled();
	await expect(page.getByLabel('Thuisteam')).toHaveValue('');
	await expect(page.locator('input[name="id"]')).not.toHaveValue(firstId);
	expect(matchesWithHome('HC Proefveld H1')).toMatchObject([
		{ id: firstId, source: 'manual', status: 'played', cards_green: 0, cards_red: 0 }
	]);
	expect(query('SELECT * FROM match_revision WHERE match_id = ?', firstId)).toHaveLength(1);
	expect(
		query(
			'SELECT p.display_name FROM match m JOIN person p ON p.id = m.partner_id WHERE m.id = ?',
			firstId
		)
	).toEqual([{ display_name: 'Zoë Voorbeeld' }]);
	// The partner just created is offered for the next match.
	const partner = page.getByLabel('Collega-scheidsrechter');
	const list = await partner.getAttribute('list');
	await expect(page.locator(`datalist#${list} option[value="Zoë Voorbeeld"]`)).toHaveCount(1);

	await page.getByRole('link', { name: 'Wedstrijden', exact: true }).click();
	await expect(page.getByRole('link', { name: /HC Proefveld H1/ })).toBeVisible();
	await expectNoSidewaysScroll(page);
	expect(violations).toEqual([]);
});

test('counts cards, and a post delivered twice makes one match', async ({ page }) => {
	const violations = await signIn(page);
	await openNew(page);
	await page.getByLabel('Thuisteam').fill('HC Dubbel H1');
	await page.getByLabel('Collega-scheidsrechter').fill('Dubbel Proefpersoon');
	const yellow = page.getByLabel('Gele kaarten', { exact: true });
	await page.getByRole('button', { name: 'Eén meer: Gele kaarten' }).click();
	await page.getByRole('button', { name: 'Eén meer: Gele kaarten' }).click();
	await expect(yellow).toHaveValue('2');
	const red = page.getByLabel('Rode kaarten', { exact: true });
	await page.getByRole('button', { name: 'Eén minder: Rode kaarten' }).click();
	await expect(red).toHaveValue('0');

	// The server gets the same post twice, as after a connection that dropped before the answer.
	await page.route('**/api/outbox', async (route) => {
		await route.fetch();
		await route.continue();
	});
	await saveButton(page).click();

	await expect(page).toHaveURL(/\/wedstrijden\?opgeslagen=/);
	expect(matchesWithHome('HC Dubbel H1')).toMatchObject([{ cards_yellow: 2, cards_red: 0 }]);
	expect(query('SELECT * FROM person WHERE display_name = ?', 'Dubbel Proefpersoon')).toHaveLength(
		1
	);
	expect(
		query('SELECT * FROM match_revision WHERE match_id = ?', matchesWithHome('HC Dubbel H1')[0].id)
	).toHaveLength(1);
	expect(violations).toEqual([]);
});

test('completes a scheduled match later, with item grades', async ({ page }) => {
	const violations = await signIn(page);
	await openNew(page);
	await page.getByRole('radio', { name: 'Gepland' }).check();
	await expect(page.getByLabel('Groene kaarten', { exact: true })).toHaveCount(0);
	await page.getByLabel('Thuisteam').fill('HC Later H1');
	await saveButton(page).click();
	await expect(page).toHaveURL(/\/wedstrijden\?opgeslagen=/);
	expect(matchesWithHome('HC Later H1')).toMatchObject([
		{ status: 'scheduled', cards_green: null }
	]);

	await openEditFromList(page, /HC Later H1/);
	await page.getByRole('radio', { name: 'Gespeeld' }).check();
	await page.getByRole('button', { name: 'Geen kaarten' }).click();
	await page.locator('summary', { hasText: 'Zelf' }).click();
	const answer = (item: string, score: number) =>
		page
			.getByRole('radiogroup', { name: new RegExp(`${item}\\s*\\(Zelf\\)`) })
			.getByRole('radio', { name: new RegExp(`^${score} `) })
			.check();
	await answer('Wedstrijdmanagement', 3);
	await answer('Toepassing spelregels', 4);
	await answer('Persoonlijkheid', 4);
	const output = page.locator('details[open] output');
	await expect(output).toHaveText('3 van 4 beantwoord');

	// An incomplete set is refused in the browser; everything typed stays.
	await saveButton(page).click();
	await expect(page.getByRole('alert')).toContainText('beantwoord alle onderdelen');
	await expect(page.getByRole('radiogroup', { name: /Samenwerken\s*\(Zelf\)/ })).toHaveAttribute(
		'aria-invalid',
		'true'
	);
	await expect(page.getByLabel('Thuisteam')).toHaveValue('HC Later H1');
	await expect(
		page.getByRole('radiogroup', { name: /Samenwerken\s*\(Zelf\)/ })
	).toHaveAccessibleDescription(/beantwoord alle onderdelen/);

	await answer('Samenwerken', 5);
	await expect(output).toHaveText('Cijfer: 8');
	await expectNoSidewaysScroll(page);
	await saveButton(page).click();
	await expect(page).toHaveURL(/\/wedstrijden\?opgeslagen=/);
	const [row] = matchesWithHome('HC Later H1');
	expect(row).toMatchObject({ status: 'played', cards_green: 0 });
	expect(query('SELECT * FROM match_grade WHERE match_id = ?', row.id)).toMatchObject([
		{ source: 'self', score_10: 8, raw_total: 16, raw_max: 20 }
	]);

	// The server refuses going back to scheduled, and links the message to the field.
	await openEditFromList(page, /HC Later H1/);
	await page.getByRole('radio', { name: 'Gepland' }).check();
	await page.getByLabel('Notities').fill('Blijft staan');
	await saveButton(page).click();
	const alert = page.getByRole('alert');
	await expect(alert.getByRole('link', { name: /moet op Gespeeld staan/ })).toHaveAttribute(
		'href',
		'#status'
	);
	await expect(page.getByRole('radiogroup', { name: 'Status' })).toHaveAttribute(
		'aria-invalid',
		'true'
	);
	await expect(page.getByLabel('Notities')).toHaveValue('Blijft staan');
	expect(violations).toEqual([]);
});

test('takes one grade per tournament and pre-fills it on the next match', async ({ page }) => {
	const violations = await signIn(page);
	await openNew(page);
	await page.getByRole('radio', { name: 'Internationaal' }).check();
	await expect(page.locator('summary')).toHaveCount(0);
	await expect(page.getByLabel('Thuisteam')).toHaveCount(0);
	await expect(page.getByLabel('Categorie')).toBeVisible();

	// A refused field says why, next to it and to a screen reader.
	await page.getByLabel('Toernooicijfer (1 tot 10)').fill('11');
	await saveButton(page).click();
	const tournamentGrade = page.getByLabel('Toernooicijfer (1 tot 10)');
	await expect(tournamentGrade).toHaveAttribute('aria-invalid', 'true');
	await expect(tournamentGrade).toHaveAccessibleDescription(/cijfer van 1 tot 10/);
	await expect(page).toHaveURL('/wedstrijden/nieuw');
	await page.getByLabel('Thuisland').fill('Nederland');
	await page.getByLabel('Uitland').fill('België');
	await page.getByLabel('Toernooi', { exact: true }).fill('Proef Cup');
	await page.getByLabel('Toernooicijfer (1 tot 10)').fill('7,4');
	await addAnother(page).click();
	await expect(page).toHaveURL(/\/wedstrijden\/nieuw\?opgeslagen=/);
	await expect(saveButton(page)).toBeEnabled();

	// The scope of the last match is the default now.
	await expect(page.getByRole('radio', { name: 'Internationaal' })).toBeChecked();
	await page.getByLabel('Toernooi', { exact: true }).fill('Proef Cup');
	await expect(page.getByLabel('Toernooicijfer (1 tot 10)')).toHaveValue('7,4');
	await saveButton(page).click();
	await expect(page).toHaveURL(/\/wedstrijden\?opgeslagen=/);
	expect(
		query(
			'SELECT g.score_10 FROM tournament_grade g JOIN competition c ON c.id = g.competition_id WHERE c.name = ?',
			'Proef Cup'
		)
	).toEqual([{ score_10: 7.4 }]);
	expect(violations).toEqual([]);
});
