import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backgroundColor, manifest, themeColor } from '../../src/lib/pwa/manifest';

const root = resolve(import.meta.dirname, '../..');
const hex = /^#[0-9a-f]{6}$/i;

describe('web app manifest', () => {
	it('has the Dutch app identity', () => {
		expect(manifest.name).toBe('KNHB Statistieken');
		expect(manifest.short_name.length).toBeGreaterThan(0);
		expect(manifest.lang).toBe('nl');
		expect(manifest.description.length).toBeGreaterThan(0);
	});

	it('is an installable standalone app rooted at /', () => {
		expect(manifest.display).toBe('standalone');
		expect(manifest.start_url).toBe('/');
		expect(manifest.scope).toBe('/');
	});

	it('uses valid theme and background colours', () => {
		expect(manifest.theme_color).toMatch(hex);
		expect(manifest.background_color).toMatch(hex);
		expect(manifest.theme_color).toBe(themeColor);
		expect(manifest.background_color).toBe(backgroundColor);
	});

	it('lists 192 and 512 icons plus exactly one separate 512 maskable icon', () => {
		const sizes = manifest.icons.map((icon) => icon.sizes);
		expect(sizes).toContain('192x192');
		expect(sizes).toContain('512x512');

		const maskable = manifest.icons.filter((icon) => icon.purpose === 'maskable');
		expect(maskable).toHaveLength(1);
		expect(maskable[0].sizes).toBe('512x512');

		// 'any maskable' on one icon is rendered badly on some devices.
		for (const icon of manifest.icons) {
			expect(icon.purpose ?? 'any').not.toContain(' ');
		}
	});

	it('points every icon at an existing PNG in static/', () => {
		for (const icon of manifest.icons) {
			expect(icon.type).toBe('image/png');
			expect(existsSync(resolve(root, 'static', icon.src.replace(/^\//, ''))), icon.src).toBe(true);
		}
	});
});

describe('src/app.html', () => {
	const html = readFileSync(resolve(root, 'src/app.html'), 'utf8');

	it('is Dutch and repeats the manifest theme colour', () => {
		expect(html).toContain('<html lang="nl">');
		expect(html).toContain(`<meta name="theme-color" content="${themeColor}" />`);
	});

	it('links the manifest exactly once', () => {
		expect(html.match(/rel="manifest"/g)).toHaveLength(1);
		expect(html).toContain('href="/manifest.webmanifest"');
	});

	it('links icons that exist', () => {
		const hrefs = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map(
			(match) => match[1]
		);
		expect(hrefs.length).toBeGreaterThan(0);
		for (const href of hrefs) {
			expect(existsSync(resolve(root, 'static', href.replace(/^\//, ''))), href).toBe(true);
		}
	});
});
