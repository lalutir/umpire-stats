import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import config from '../../svelte.config.js';

// Static guards for the Content-Security-Policy and CSRF set-up. The headers themselves are
// asserted against the production build in tests/e2e/auth.spec.ts.
const root = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const csp = config.kit?.csp;
const directives = (csp?.directives ?? {}) as Record<string, string[]>;

describe('kit.csp (the one place the policy is set)', () => {
	it('uses nonce mode', () => {
		expect(csp?.mode).toBe('nonce');
	});

	it('sets the required directives', () => {
		expect(directives['default-src']).toEqual(['self']);
		expect(directives['script-src']).toEqual(['self']);
		expect(directives['style-src']).toEqual(['self']);
		expect(directives['object-src']).toEqual(['none']);
		expect(directives['base-uri']).toEqual(['self']);
		expect(directives['form-action']).toEqual(['self']);
		expect(directives['frame-ancestors']).toEqual(['none']);
		expect(directives['worker-src']).toEqual(['self']);
		expect(directives['manifest-src']).toEqual(['self']);
		expect(directives['img-src']).toEqual(['self', 'data:']);
	});

	it('allows the one inline style attribute SvelteKit itself renders, by hash and nothing else', () => {
		// the route announcer's style, as written in SvelteKit's generated root component
		const kitSource = readFileSync(
			join(root, 'node_modules/@sveltejs/kit/src/core/sync/write_root.js'),
			'utf8'
		);
		const announcerStyle = kitSource.match(/id="svelte-announcer"[^>]*?style="([^"]+)"/)?.[1];
		expect(announcerStyle, 'announcer style found in SvelteKit').toBeTruthy();
		const hash = `sha256-${createHash('sha256').update(announcerStyle!).digest('base64')}`;
		expect(directives['style-src-attr']).toEqual(['unsafe-hashes', hash]);
		// 'unsafe-hashes' appears nowhere else
		for (const [name, values] of Object.entries(directives)) {
			if (name !== 'style-src-attr') expect(values, name).not.toContain('unsafe-hashes');
		}
	});

	it("has no 'unsafe-inline', 'unsafe-eval' or wildcard in any directive", () => {
		for (const [name, values] of Object.entries(directives)) {
			for (const value of values) {
				expect(value, name).not.toMatch(/unsafe-inline|unsafe-eval|^\*$|^https?:$/);
			}
		}
		// not even written down anywhere in the config (comments aside)
		expect(read('svelte.config.js').replace(/\/\/[^\n]*/g, '')).not.toMatch(/unsafe-(inline|eval)/);
	});

	it("turns SvelteKit's origin check off only because the hook applies the same rule", () => {
		expect(config.kit?.csrf).toEqual({ trustedOrigins: ['*'] });
		expect(read('src/lib/server/auth/handle.ts')).toContain(
			'if (!dev && isForm(request) && origin !== url.origin)'
		);
		expect(read('src/hooks.server.ts')).toMatch(/createHandle\(getAuthContext, \{\s*dev,/);
	});
});

describe('no CSP anywhere else', () => {
	it('the Caddyfile sets no Content-Security-Policy header (only a note saying so)', () => {
		const lines = read('Caddyfile')
			.split('\n')
			.map((line) => line.trim())
			.filter((line) => line !== '' && !line.startsWith('#'));
		expect(lines.filter((line) => /content-security-policy/i.test(line))).toEqual([]);
	});

	it('the app does not set the header by hand and src/app.html has no CSP meta tag', () => {
		const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
			.filter((name) => /\.(ts|js|svelte|html)$/.test(name))
			.map((name) => ({
				path: relative(root, join(root, 'src', name))
					.split(sep)
					.join('/'),
				text: readFileSync(join(root, 'src', name), 'utf8')
			}));
		const offenders = files.filter((file) => /content-security-policy/i.test(file.text));
		expect(offenders.map((file) => file.path)).toEqual([]);
	});
});

describe('no inline styles or inline event handlers in what the server renders', () => {
	const sources = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
		.filter((name) => /\.(svelte|html)$/.test(name))
		.map((name) => ({
			path: `src/${name.split(sep).join('/')}`,
			text: readFileSync(join(root, 'src', name), 'utf8')
		}));

	it('scans app.html and the components', () => {
		const paths = sources.map((file) => file.path);
		expect(paths).toContain('src/app.html');
		expect(paths).toContain('src/routes/login/+page.svelte');
		expect(paths).toContain('src/lib/components/ErrorSummary.svelte');
	});

	it('has no style attribute and no style: directive', () => {
		// markup only: the text between <style> tags and <script> blocks is not markup
		const offenders = sources.filter((file) => {
			const markup = file.text
				.replace(/<style[\s\S]*?<\/style>/g, '')
				.replace(/<script[\s\S]*?<\/script>/g, '');
			return /\sstyle\s*=|\sstyle:[\w-]+/.test(markup);
		});
		expect(offenders.map((file) => file.path)).toEqual([]);
	});

	it('has no inline event handler attribute with a string value and no javascript: URL', () => {
		const offenders = sources.filter((file) =>
			/\son[a-z]+\s*=\s*["']|href\s*=\s*["']\s*javascript:/i.test(file.text)
		);
		expect(offenders.map((file) => file.path)).toEqual([]);
	});

	it('app.html wraps the page in a class, not an inline style', () => {
		const html = read('src/app.html');
		expect(html).toContain('class="app-root"');
		expect(read('src/app.css')).toMatch(/\.app-root\s*\{\s*display:\s*contents/);
	});
});
