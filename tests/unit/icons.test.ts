import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifest } from '../../src/lib/pwa/manifest';
import { decodePng, pixelAt } from '../helpers/png';

const iconsDir = resolve(import.meta.dirname, '../../static/icons');
const read = (name: string) => readFileSync(resolve(iconsDir, name));

// The icon set that `npm run icons:generate` produces from static/icons/icon.svg.
const PNG_ICONS = [
	{ file: 'pwa-192x192.png', size: 192 },
	{ file: 'pwa-512x512.png', size: 512 },
	{ file: 'maskable-icon-512x512.png', size: 512 },
	{ file: 'apple-touch-icon-180x180.png', size: 180 }
];

describe('icon source (static/icons/icon.svg)', () => {
	const svg = read('icon.svg').toString('utf8');

	it('is a square 512 artwork', () => {
		expect(svg).toContain('viewBox="0 0 512 512"');
	});

	it('is original artwork: no embedded or linked images, so no KNHB logo', () => {
		expect(svg).not.toMatch(/<image\b/i);
		expect(svg).not.toMatch(/(?:xlink:)?href\s*=/i);
		expect(svg).not.toMatch(/data:image/i);
	});
});

describe.each(PNG_ICONS)('$file', ({ file, size }) => {
	const png = decodePng(read(file));

	it(`is a ${size}x${size} PNG`, () => {
		expect(png.width).toBe(size);
		expect(png.height).toBe(size);
	});

	it('is fully opaque (launchers paint transparent pixels black)', () => {
		let transparent = 0;
		for (let i = 3; i < png.pixels.length; i += 4) {
			if (png.pixels[i] !== 255) transparent++;
		}
		expect(transparent).toBe(0);
	});
});

describe('maskable icon safe zone', () => {
	// Launchers mask the icon with a shape that may cut everything outside a circle of
	// radius 0.4 x size around the centre (the 80% safe zone). The glyph must stay inside it.
	const maskable = manifest.icons.find((icon) => icon.purpose === 'maskable');

	it('is the manifest maskable entry', () => {
		expect(maskable?.src).toBe('/icons/maskable-icon-512x512.png');
	});

	it('keeps every glyph pixel inside the safe zone and bleeds the background to the edge', () => {
		const png = decodePng(read('maskable-icon-512x512.png'));
		const background = pixelAt(png, 0, 0);
		const centre = png.width / 2;
		const safeRadius = png.width * 0.4;

		let outside = 0;
		let glyphInside = 0;
		for (let y = 0; y < png.height; y++) {
			for (let x = 0; x < png.width; x++) {
				const distance = Math.hypot(x + 0.5 - centre, y + 0.5 - centre);
				const isBackground = pixelAt(png, x, y).join() === background.join();
				if (distance > safeRadius) {
					if (!isBackground) outside++;
				} else if (!isBackground) {
					glyphInside++;
				}
			}
		}

		expect(outside, 'non-background pixels outside the safe zone').toBe(0);
		expect(glyphInside, 'glyph pixels inside the safe zone').toBeGreaterThan(1000);
	});

	it('has the same background in all four corners', () => {
		const png = decodePng(read('maskable-icon-512x512.png'));
		const last = png.width - 1;
		const corners = [
			pixelAt(png, 0, 0),
			pixelAt(png, last, 0),
			pixelAt(png, 0, last),
			pixelAt(png, last, last)
		].map((pixel) => pixel.join());
		expect(new Set(corners).size).toBe(1);
	});
});

describe('favicon.ico', () => {
	it('is an ICO file with at least one image', () => {
		const ico = read('favicon.ico');
		expect(ico.readUInt16LE(0)).toBe(0); // reserved
		expect(ico.readUInt16LE(2)).toBe(1); // type: icon
		expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(1); // image count
	});
});
