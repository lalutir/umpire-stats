// The PDF import in a real browser on the production build: upload several files at once (one of
// them not a PDF), read the preview, confirm, upload again, work the "cards missing" list, undo.
// The PDFs are synthetic (tests/helpers/refassist-pdf.ts); every name is fictional.

import { buildFormPdf } from '../helpers/refassist-pdf';
import { createOwner, expect, logIn, test } from './helpers';

const OWNER = 'Test Umpire';
const PEOPLE = { umpire1: 'Test Partner', umpire2: OWNER, coach: 'Test Coach' };

function form(
	kind: 'self' | 'partner',
	start: string,
	home: string,
	away: string,
	scores: number[]
) {
	return buildFormPdf({
		kind,
		template: 'T2',
		author: kind === 'self' ? OWNER : 'Test Partner',
		people: PEOPLE,
		start,
		home,
		away,
		scores
	});
}

function pdf(name: string, buffer: Buffer) {
	return { name, mimeType: 'application/pdf', buffer };
}

test('uploads several files, previews, confirms, ignores a repeat and undoes', async ({ page }) => {
	// None of the import pages may trip the Content-Security-Policy (no inline script or style).
	const violations: string[] = [];
	page.on('console', (message) => {
		if (/content security policy/i.test(message.text())) violations.push(message.text());
	});
	const owner = await createOwner();
	await logIn(page, owner);

	const home = 'Test HC Een JO12-1';
	const away = 'Test HC Twee JO12-2';
	await page.goto('/importeren');
	await expect(
		page.getByRole('heading', { level: 1, name: 'Feedbackformulieren importeren' })
	).toBeVisible();
	await page
		.getByLabel('PDF-bestanden')
		.setInputFiles([
			pdf('zelf.pdf', form('self', '11-10-2026 10:30', home, away, [3, 3, 3, 3])),
			pdf('collega.pdf', form('partner', '11-10-2026 10:30', home, away, [4, 4, 4, 4])),
			{ name: 'notities.txt', mimeType: 'text/plain', buffer: Buffer.from('geen pdf') }
		]);
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();

	// The preview: nothing is saved yet, and each file has its own status.
	await expect(page).toHaveURL(/\/importeren\/[0-9a-f-]{36}$/);
	await expect(page.getByText('Dit is een voorbeeld. Er is nog niets opgeslagen.')).toBeVisible();
	const files = page.getByRole('region', { name: 'Bestanden' }).getByRole('listitem');
	await expect(files).toHaveCount(3);
	await expect(files.nth(0)).toContainText('zelf.pdf');
	await expect(files.nth(0)).toContainText('Wordt toegevoegd');
	await expect(files.nth(0)).toContainText('Zelf');
	await expect(files.nth(0)).toContainText('6,00');
	await expect(files.nth(1)).toContainText('Collega');
	await expect(files.nth(1)).toContainText('8,00');
	await expect(files.nth(2)).toContainText('Mislukt');
	await expect(files.nth(2)).toContainText('Dit is geen PDF-bestand.');
	await expect(
		page.getByRole('heading', { level: 3, name: new RegExp(`${home} – ${away}`) })
	).toBeVisible();
	await expect(page.getByRole('main').getByText('Nieuwe wedstrijd', { exact: true })).toBeVisible();
	await expect(page.getByText('Kaarten onbekend')).toBeVisible();

	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();
	await expect(files.nth(0)).toContainText('Toegevoegd');
	const runUrl = page.url();

	// The same file again changes nothing: it is reported and the run is closed at once.
	await page.goto('/importeren');
	await page
		.getByLabel('PDF-bestanden')
		.setInputFiles([
			pdf('zelf-opnieuw.pdf', form('self', '11-10-2026 10:30', home, away, [3, 3, 3, 3]))
		]);
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Bestanden' })).toContainText(
		'Al eerder geïmporteerd'
	);
	await expect(page.getByRole('button', { name: 'Bevestigen en importeren' })).toHaveCount(0);

	// Undo hides what the first run added.
	await page.goto(runUrl);
	await page.getByRole('button', { name: 'Import ongedaan maken' }).click();
	await expect(
		page.getByText('De import is ongedaan gemaakt. 1 wedstrijd is verborgen.')
	).toBeVisible();
	await expect(page.getByText('Ongedaan gemaakt').first()).toBeVisible();
	expect(violations).toEqual([]);
});

test('works the cards-missing list, and an undo is refused once the match was edited', async ({
	page
}) => {
	const owner = await createOwner();
	await logIn(page, owner);

	const home = 'Test HC Drie D1';
	const away = 'Test HC Vier D2';
	await page.goto('/importeren');
	await page
		.getByLabel('PDF-bestanden')
		.setInputFiles([pdf('zelf.pdf', form('self', '18-10-2026 12:00', home, away, [2, 3, 3, 4]))]);
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();
	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();
	const runUrl = page.url();

	await page.getByRole('link', { name: /Kaartaantallen invullen/ }).click();
	await expect(page).toHaveURL(/\/wedstrijden\/kaarten-aanvullen$/);
	const item = page.getByRole('listitem').filter({ hasText: `${home} – ${away}` });
	await expect(item).toHaveCount(1);
	await item.getByLabel('Groen').fill('1');
	await item.getByLabel('Geel').fill('0');
	await item.getByLabel('Rood').fill('0');
	await item.getByRole('button', { name: /^Opslaan/ }).click();
	await expect(page.getByText('De kaarten zijn opgeslagen.')).toBeVisible();
	await expect(page.getByRole('listitem').filter({ hasText: `${home} – ${away}` })).toHaveCount(0);

	// The match changed after the import: undoing it would hide the cards, so it is refused.
	await page.goto(runUrl);
	await page.getByRole('button', { name: 'Import ongedaan maken' }).click();
	await expect(
		page.getByText('Ongedaan maken kan niet: 1 wedstrijd is na de import gewijzigd.')
	).toBeVisible();
});

test('the import pages need a login', async ({ page, request }) => {
	for (const path of ['/importeren', '/wedstrijden/kaarten-aanvullen']) {
		await page.goto(path);
		await expect(page).toHaveURL(/\/inloggen/);
	}
	const response = await request.post('/importeren?/uploaden', {
		headers: { origin: 'http://127.0.0.1:4178' },
		multipart: {
			files: { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }
		},
		maxRedirects: 0
	});
	expect([303, 401, 403]).toContain(response.status());
});
