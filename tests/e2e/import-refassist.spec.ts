// The RefAssist import in a real browser on the production build, on a phone viewport: upload a
// saved page, read the preview, confirm, see the round on the match and in the statistics, open the
// number. The page is built in code and every name is fictional. The e2e database is shared, so this
// spec uses its own season (2018-2019) and never asserts a global count.

import { matchCardHtml, refassistPage } from '../helpers/refassist-page';
import { createOwner, expect, logIn, test, watchForCspViolations } from './helpers';

const html = refassistPage(
	matchCardHtml({
		id: '900001',
		home: 'Rondeclub D1',
		away: 'Finaleclub D1',
		date: 'zo 16 sep 2018',
		poules: 'Dames - Zilveren Cup Dames Ronde 4 - D',
		colleagues: 'q. Rondeman'
	})
);

test('imports a saved page and shows the round on the match and in the statistics', async ({
	page
}) => {
	const violations = watchForCspViolations(page);
	const owner = await createOwner();
	await logIn(page, owner);

	await page.goto('/importeren');
	await page.getByRole('link', { name: 'Aanwijzingen uit RefAssist importeren' }).click();
	await page.getByLabel('Opgeslagen pagina').setInputFiles({
		name: 'aanwijzingen.htm',
		mimeType: 'text/html',
		buffer: Buffer.from(html)
	});
	await page.getByRole('button', { name: 'Voorbeeld maken' }).click();

	await expect(page).toHaveURL(/\/importeren\/refassist\/[0-9a-f-]{36}$/);
	await expect(page.getByText('Dit is een voorbeeld. Er is nog niets opgeslagen.')).toBeVisible();
	await expect(page.getByLabel('Competitie', { exact: true })).toHaveValue('Zilveren Cup Dames');
	await expect(page.getByLabel('Ronde (leeg als er geen is)')).toHaveValue('Ronde 4');
	await page.getByRole('button', { name: 'Bevestigen en importeren' }).click();
	await expect(page.getByText('Deze import is uitgevoerd.')).toBeVisible();

	await page.getByText('Toon alle kaarten').click();
	await page.getByRole('link', { name: /Wedstrijd openen/ }).click();
	await expect(page.getByRole('main')).toContainText('Ronde 4');

	await page.goto('/statistieken/wedstrijden?van=2018-09-01&tot=2019-07-31');
	const rounds = page.getByRole('region', { name: 'Rondes per toernooi' });
	await expect(rounds).toContainText('Zilveren Cup Dames');
	await rounds.getByRole('table').getByRole('link', { name: '1', exact: true }).click();
	await expect(page).toHaveURL(/\/wedstrijden\?selectie=1&.*ronde=ronde\+4/);
	await expect(page.getByRole('main')).toContainText('Rondeclub D1');

	expect(violations).toEqual([]);
});
