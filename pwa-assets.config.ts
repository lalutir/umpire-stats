import { defineConfig } from '@vite-pwa/assets-generator/config';
import { backgroundColor } from './src/lib/pwa/manifest';

// Generates the PNG icons next to the source image: `npm run icons:generate`.
// icon.svg has a full-bleed background and keeps its glyph inside the maskable safe zone
// (circle of radius 0.4 x canvas), so no extra padding is added to any variant.
export default defineConfig({
	preset: {
		transparent: {
			sizes: [192, 512],
			favicons: [[48, 'favicon.ico']],
			padding: 0
		},
		maskable: {
			sizes: [512],
			padding: 0,
			resizeOptions: { background: backgroundColor, fit: 'contain' }
		},
		apple: {
			sizes: [180],
			padding: 0,
			resizeOptions: { background: backgroundColor, fit: 'contain' }
		}
	},
	images: ['static/icons/icon.svg']
});
