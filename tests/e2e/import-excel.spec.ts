// The Excel import in a real browser on the production build: upload a workbook, read the preview
// (nothing is saved), confirm, upload an appended copy with a typo in a partner's name and choose
// "same as", upload the same file again (nothing changes), set discipline and competition on some
// of the matches, see that the first import can no longer be undone and the second can, and open
// the verification report. The workbooks are built in code (tests/helpers/xlsx.ts); every name is
// fictional. The e2e database is shared with the other specs, so this one lives in its own season
// (2019/2020) and never asserts a global count.

import { smallWorkbook } from '../helpers/excel-fixture';
import type { SheetInput } from '../helpers/xlsx';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The three matches of the first import: rows 3 to 5 of the sheet. */
function firstWorkbook(options: { extraRow?: boolean } = {}): Buffer {
	const rows = options.extraRow ? 4 : 3;
	const totals: SheetInput[] = [
		{
			name: 'Totaal nationaal',
			rows: [
				['Totaal nationaal'],
				null,
				[null, 'Groene kaarten', { f: `SUM(Nationaal!I3:I${rows + 2})`, v: 1 }],
				[null, 'Aantal wedstrijden', { f: `COUNT(Nationaal!B3:B${rows + 2})`, v: rows }]
			]
		}
	];
	return Buffer.from(
		smallWorkbook(
			(sheet) => {
				sheet
					.season('2019/2020')
					.match({ partner: 'Zoë Teststra', self: 8, partnerGrade: 7, green: 0, yellow: 0, red: 0 })
					.match({ partner: 'Zoë Teststra', self: '=9/1.2', green: 1, yellow: 0, red: 0 })
					.match({ partner: 'Quinten Proefman', self: 6, green: 0, yellow: 0, red: 0 });
				// The appended copy: a fourth match, with a typo in the partner's name.
				if (options.extraRow) {
					sheet.match({ partner: 'Quinten Proefmann', self: 7, green: 0, yellow: 0, red: 0 });
				}
			},
			{ totals }
		)
	);
}

function workbook(name: string, buffer: Buffer) {
	return { name, mimeType: XLSX, buffer };
}

test('imports a sheet: preview, name review, confirm, repeat, bulk edit, undo order, report', async ({
	page
}) => {
	const violations = watchForCspViolations(page);
	const owner = await createOwner();
	await logIn(page, owner);

	// --- First upload: preview, nothing saved, confirm ---------------------------------------------
	await page.goto('/importeren');
	await page.getByRole('link', { name: 'Excel-sheet importeren' }).click();
	await expect(page).toHaveURL('/importeren/excel');
	await expect(
		page.getByRole('heading', { level: 1, name: 'Excel-sheet importeren' })
	).toBeVisible();
	await page
		.getByLabel('Excel-bestand')
		.setInputFiles(workbook('wedstrijden.xlsx', firstWorkbook()));
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();

	await expect(page).toHaveURL(/\/importeren\/excel\/[0-9a-f-]{36}$/);
	await expect(page.getByText('Dit is een voorbeeld. Er is nog niets opgeslagen.')).toBeVisible();
	const totals = page.getByRole('region', { name: 'Samenvatting' });
	await expect(totals).toContainText(/Nieuwe wedstrijden\s*3(?!\d)/);
	await expect(totals).toContainText(/Mislukt\s*0(?!\d)/);
	const firstRun = page.url();

	// The preview is the real import, rolled back: the season of this workbook does not exist yet.
	await page.goto('/wedstrijden/bulkbewerken');
	await expect(page.getByLabel('Seizoen').locator('option', { hasText: '2019-2020' })).toHaveCount(
		0
	);

	await page.goto(firstRun);
	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Samenvatting' })).toContainText(
		/Nieuwe wedstrijden\s*3(?!\d)/
	);

	// --- Second upload: one more row, a typo in a name, "same as" ------------------------------------
	await page.goto('/importeren/excel');
	await page
		.getByLabel('Excel-bestand')
		.setInputFiles(workbook('wedstrijden-bijgewerkt.xlsx', firstWorkbook({ extraRow: true })));
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();
	await expect(page.getByText('Dit is een voorbeeld. Er is nog niets opgeslagen.')).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Namen controleren' })).toBeVisible();
	await expect(page.getByText('Persoon: Quinten Proefmann')).toBeVisible();
	await expect(page.getByRole('region', { name: 'Samenvatting' })).toContainText(
		/Nieuwe wedstrijden\s*1(?!\d)/
	);
	await expect(page.getByRole('region', { name: 'Samenvatting' })).toContainText(
		/Ongewijzigd\s*3(?!\d)/
	);

	await page.getByRole('radio', { name: /Quinten Proefman \(\d+% gelijk\)/ }).check();
	await page.getByRole('button', { name: 'Voorbeeld verversen' }).click();
	await expect(page.getByRole('radio', { name: /Quinten Proefman \(\d+% gelijk\)/ })).toBeChecked();
	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();
	const secondRun = page.url();

	// --- The same file again: nothing changes ---------------------------------------------------------
	await page.goto('/importeren/excel');
	await page
		.getByLabel('Excel-bestand')
		.setInputFiles(workbook('wedstrijden-bijgewerkt.xlsx', firstWorkbook({ extraRow: true })));
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();
	await expect(
		page.getByText('Er was niets nieuws: alles uit dit bestand stond er al.')
	).toBeVisible();
	await expect(page.getByRole('region', { name: 'Samenvatting' })).toContainText(
		/Nieuwe wedstrijden\s*0(?!\d)/
	);
	await expect(page.getByRole('button', { name: 'Bevestigen en importeren' })).toHaveCount(0);

	// --- Bulk edit: discipline and competition for the first two matches ---------------------------
	await page.goto('/wedstrijden/bulkbewerken');
	await page.getByLabel('Seizoen').selectOption({ label: '2019-2020' });
	await page.getByRole('button', { name: 'Filteren' }).click();
	await expect(page.getByRole('checkbox')).toHaveCount(4 + 1 /* the "only without" filter */);
	await page.getByRole('checkbox', { name: /nummer 1\b/ }).check();
	await page.getByRole('checkbox', { name: /nummer 2\b/ }).check();
	await page.getByLabel('Veld of zaal', { exact: true }).selectOption({ label: 'Veld' });
	await page.getByLabel('Competitie', { exact: true }).fill('Hoofdklasse E2E');
	await page.getByRole('button', { name: 'Toepassen op de gekozen wedstrijden' }).click();
	await expect(page.getByText('2 van de 2 wedstrijden zijn aangepast.')).toBeVisible();
	// The filter survived the round trip, and the two matches now show their competition.
	await expect(page.getByLabel('Seizoen')).toHaveValue(/.+/);
	await expect(page.getByText('Competitie: Hoofdklasse E2E')).toHaveCount(2);

	// --- Undo: the first import was edited since, the second was not -------------------------------------
	await page.goto(firstRun);
	await page.getByRole('button', { name: 'Import ongedaan maken' }).click();
	await expect(
		page.getByText('Ongedaan maken kan niet: 2 wedstrijden zijn na de import gewijzigd.')
	).toBeVisible();
	await expect(page.getByText('Geïmporteerd', { exact: true })).toBeVisible();

	await page.goto(secondRun);
	await page.getByRole('button', { name: 'Import ongedaan maken' }).click();
	await expect(
		page.getByText('De import is ongedaan gemaakt. 1 wedstrijd is verborgen.')
	).toBeVisible();

	// --- The report against the Totaal sheet of the first workbook ------------------------------------
	await page.goto(firstRun);
	await page.getByRole('link', { name: 'Controle tegen de Totaal-bladen bekijken' }).click();
	await expect(
		page.getByRole('heading', { level: 1, name: 'Controle tegen de Totaal-bladen' })
	).toBeVisible();
	// The checks are a list of items (one per metric), not a table: it has to fit a phone.
	await expect(page.getByRole('listitem').filter({ hasText: 'Groene kaarten' })).toContainText(
		'Gelijk'
	);
	await expect(page.getByRole('listitem').filter({ hasText: 'Aantal wedstrijden' })).toContainText(
		'Gelijk'
	);

	expect(violations).toEqual([]);
});

test('refuses a file that is not a workbook, in Dutch, and saves nothing', async ({ page }) => {
	const violations = watchForCspViolations(page);
	const owner = await createOwner();
	await logIn(page, owner);

	await page.goto('/importeren/excel');
	await page.getByLabel('Excel-bestand').setInputFiles({
		name: 'wedstrijden.xlsx',
		mimeType: XLSX,
		buffer: Buffer.from('%PDF-1.7 dit is geen werkmap')
	});
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();
	await expect(page.getByRole('alert')).toContainText(
		'Dit is geen Excel-bestand. Kies een bestand met de extensie .xlsx.'
	);
	await expect(page).toHaveURL(/\/importeren\/excel(\?.*)?$/);
	expect(violations).toEqual([]);
});
