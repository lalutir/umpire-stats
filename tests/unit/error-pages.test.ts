import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Static guards for the pages and headers the hook cannot cover.
const root = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const ROBOTS = '<meta name="robots" content="noindex, nofollow" />';

describe('src/error.html (the fallback page)', () => {
	const page = read('src/error.html');

	it('is Dutch and not to be indexed', () => {
		expect(page).toContain('<html lang="nl">');
		expect(page).toContain(ROBOTS);
		expect(page).toContain('<title>Er ging iets mis - KNHB Statistieken</title>');
	});

	it('shows the status only, with no inline style or script', () => {
		expect(page).toContain('%sveltekit.status%');
		expect(page).not.toContain('%sveltekit.error');
		expect(page).not.toMatch(/<style|<script|\sstyle=|\son\w+=/);
	});
});

it('marks every app page noindex', () => {
	expect(read('src/app.html')).toContain(ROBOTS);
});

it('keeps the security headers on Caddy, and no second CSP', () => {
	const caddyfile = read('Caddyfile')
		.split('\n')
		.filter((line) => !line.trim().startsWith('#'))
		.join('\n');
	for (const header of [
		'Strict-Transport-Security "max-age=31536000; includeSubDomains"',
		'X-Content-Type-Options "nosniff"',
		'Referrer-Policy "same-origin"',
		'Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"',
		'Cross-Origin-Opener-Policy "same-origin"',
		'X-Robots-Tag "noindex, nofollow"',
		'-Server'
	]) {
		expect(caddyfile).toContain(header);
	}
	expect(caddyfile).not.toMatch(/Content-Security-Policy/i);
});
