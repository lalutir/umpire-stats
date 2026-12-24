import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { APIRequestContext } from '@playwright/test';
import { createOwner, expect, logIn, test } from './helpers';

interface ManifestIcon {
	src: string;
	sizes: string;
	type: string;
	purpose?: string;
}

interface Manifest {
	name: string;
	lang: string;
	display: string;
	start_url: string;
	theme_color: string;
	background_color: string;
	icons: ManifestIcon[];
}

const PNG_SIGNATURE = '89504e470d0a1a0a';

function pngSize(body: Buffer): { width: number; height: number } {
	expect(body.subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE);
	// IHDR: width and height are big-endian uint32 at byte offsets 16 and 20.
	return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

async function fetchManifest(request: APIRequestContext): Promise<Manifest> {
	const response = await request.get('/manifest.webmanifest');
	expect(response.status()).toBe(200);
	return (await response.json()) as Manifest;
}

test.describe('health check', () => {
	test('/healthz is exactly "ok" and sets no cookie', async ({ request }) => {
		const response = await request.get('/healthz');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toMatch(/^text\/plain/);
		expect(response.headers()['set-cookie']).toBeUndefined();
		expect(await response.text()).toBe('ok');
	});

	// Uptime monitors often probe with HEAD; the auth guard keeps /healthz open for every method.
	test('answers HEAD with 200 and no body', async ({ request }) => {
		const response = await request.head('/healthz');
		expect(response.status()).toBe(200);
		expect(response.headers()['cache-control']).toBe('no-store');
		expect((await response.body()).length).toBe(0);
	});

	test('is read-only: other methods get 405 with an Allow header', async ({ request }) => {
		const response = await request.post('/healthz');
		expect(response.status()).toBe(405);
		expect(response.headers()['allow']).toMatch(/GET/);
	});
});

test('/robots.txt is public and disallows everything', async ({ request }) => {
	const response = await request.get('/robots.txt');
	expect(response.status()).toBe(200);
	expect((await response.text()).split('\n')).toEqual(['User-agent: *', 'Disallow: /', '']);
});

// The app pages sit behind the login (docs/decisions/0004-public-routes.md): log in first.
test.describe('home page', () => {
	test.beforeEach(async ({ page }) => {
		await logIn(page, await createOwner());
	});

	test('renders Dutch placeholder text', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
		await expect(page.getByRole('heading', { level: 1, name: 'KNHB Statistieken' })).toBeVisible();
		await expect(page.getByText('De app is in opbouw.')).toBeVisible();
		await expect(page.getByText('Niet verbonden aan of goedgekeurd door de KNHB.')).toBeVisible();
	});

	test('fits a 390px phone: one main landmark, no sideways scrolling', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('main')).toHaveCount(1);

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);
	});

	test('shows a Dutch not-found page with a tappable way back', async ({ page }) => {
		const response = await page.goto('/bestaat-niet');
		expect(response?.status()).toBe(404);
		await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
		await expect(
			page.getByRole('heading', { level: 1, name: 'Pagina niet gevonden' })
		).toBeVisible();
		await expect(page.getByText('Not Found')).toHaveCount(0);

		const home = page.getByRole('link', { name: 'Naar de startpagina' });
		const box = await home.boundingBox();
		expect(box?.height).toBeGreaterThanOrEqual(44);

		await home.click();
		await expect(page).toHaveURL('/');
		await expect(page.getByRole('heading', { level: 1, name: 'KNHB Statistieken' })).toBeVisible();
	});

	test('links the manifest once and its icons resolve', async ({ page, request }) => {
		await page.goto('/');
		await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);

		const hrefs = await page
			.locator('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')
			.evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
		expect(hrefs.length).toBeGreaterThanOrEqual(3);
		for (const href of hrefs) {
			const response = await request.get(href);
			expect(response.status(), href).toBe(200);
		}
	});
});

test.describe('PWA manifest', () => {
	test('is a valid Dutch standalone manifest', async ({ request }) => {
		const manifest = await fetchManifest(request);
		expect(manifest.name).toBe('KNHB Statistieken');
		expect(manifest.lang).toBe('nl');
		expect(manifest.display).toBe('standalone');
		expect(manifest.start_url).toBe('/');
		expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
		expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
		expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
	});

	test('is served as JSON, linked from every page', async ({ page, request }) => {
		const response = await request.get('/manifest.webmanifest');
		expect(response.headers()['content-type']).toMatch(/json/);

		await page.goto('/inloggen');
		await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
			'href',
			'/manifest.webmanifest'
		);
	});

	test('the home screen and tab icons are served with the right type and size', async ({
		page,
		request
	}) => {
		await page.goto('/inloggen');

		const appleHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
		const apple = await request.get(appleHref!);
		expect(apple.status()).toBe(200);
		expect(apple.headers()['content-type']).toBe('image/png');
		expect(pngSize(await apple.body())).toEqual({ width: 180, height: 180 });

		const svg = await request.get('/icons/icon.svg');
		expect(svg.status()).toBe(200);
		expect(svg.headers()['content-type']).toMatch(/^image\/svg\+xml/);

		const ico = await request.get('/icons/favicon.ico');
		expect(ico.status()).toBe(200);
	});

	test('every icon is a PNG of the declared size', async ({ request }) => {
		const manifest = await fetchManifest(request);
		expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

		for (const icon of manifest.icons) {
			const response = await request.get(icon.src);
			expect(response.status(), icon.src).toBe(200);
			expect(response.headers()['content-type'], icon.src).toBe('image/png');

			const [width, height] = icon.sizes.split('x').map(Number);
			expect(pngSize(await response.body()), icon.src).toEqual({ width, height });
		}
	});
});

test.describe('service worker', () => {
	test('is served as JavaScript', async ({ request }) => {
		const response = await request.get('/service-worker.js');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toMatch(/javascript/);
	});
});

test('the full export downloads as a ZIP from the settings page', async ({ page }) => {
	await logIn(page, await createOwner());
	await page.goto('/instellingen');
	await page.getByRole('link', { name: 'Alle gegevens exporteren' }).click();
	const downloading = page.waitForEvent('download');
	await page.getByRole('button', { name: 'ZIP downloaden' }).click();
	const download = await downloading;
	expect(download.suggestedFilename()).toMatch(/^knhb-export-\d{4}-\d{2}-\d{2}\.zip$/);
	const bytes = readFileSync(await download.path());
	expect(bytes.subarray(0, 4).toString('hex')).toBe('504b0304');
	// the end record closes the file: the download is complete
	expect(bytes.subarray(-22, -18).toString('hex')).toBe('504b0506');
});

// The wiring in hooks.server.ts, on the built server. reset-db.mjs cleared the folder before it.
test('the server writes a database snapshot when it starts', async ({ request }) => {
	expect((await request.get('/healthz')).ok()).toBe(true);
	const backups = join(dirname(process.env.DATABASE_PATH!), 'backups');
	expect(readdirSync(backups)).toContainEqual(
		expect.stringMatching(/^knhb-\d{4}-\d{2}-\d{2}\.db$/)
	);
});
