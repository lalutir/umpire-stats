import { nl } from '../i18n/nl';

// Imported by vite.config.ts and pwa-assets.config.ts, so it must stay free of `$lib` aliases
// and `$app` imports. Icons are generated from static/icons/icon.svg (`npm run icons:generate`).

export const themeColor = '#14532d';
export const backgroundColor = '#f4f7f5';

export interface WebManifestIcon {
	src: string;
	sizes: string;
	type: string;
	// One purpose per entry: a combined 'any maskable' icon is rendered badly on some devices.
	purpose?: 'any' | 'maskable' | 'monochrome';
}

export interface WebManifest {
	id: string;
	name: string;
	short_name: string;
	description: string;
	lang: string;
	dir: 'ltr' | 'rtl';
	start_url: string;
	scope: string;
	display: 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser';
	orientation: 'portrait-primary' | 'any';
	theme_color: string;
	background_color: string;
	categories: string[];
	icons: WebManifestIcon[];
}

export const manifest: WebManifest = {
	id: '/',
	name: nl.app.name,
	short_name: nl.app.shortName,
	description: nl.app.description,
	lang: 'nl',
	dir: 'ltr',
	start_url: '/',
	scope: '/',
	display: 'standalone',
	orientation: 'any',
	theme_color: themeColor,
	background_color: backgroundColor,
	categories: ['sports'],
	icons: [
		{ src: '/icons/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
		{ src: '/icons/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
		{
			src: '/icons/maskable-icon-512x512.png',
			sizes: '512x512',
			type: 'image/png',
			purpose: 'maskable'
		}
	]
};
