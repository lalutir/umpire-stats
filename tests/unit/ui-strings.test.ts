import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';

// CLAUDE.md: the UI is Dutch and every string lives in src/lib/i18n/nl.ts, so English can be added
// later. These checks read the sources: no visible text and no accessible name is written into a
// page or component, and no route puts a literal message into a form response.

const root = resolve(import.meta.dirname, '../..');

function sourceFiles(extension: RegExp, under: string): { path: string; text: string }[] {
	return readdirSync(join(root, under), { recursive: true, encoding: 'utf8' })
		.filter((name) => extension.test(name))
		.map((name) => ({
			path: `${under}/${name.split(sep).join('/')}`,
			text: readFileSync(join(root, under, name), 'utf8')
		}));
}

/** Removes every balanced {...} (expressions and block tags such as {#if x}, {:else}, {/if}). */
function withoutBraces(text: string): string {
	let depth = 0;
	let out = '';
	for (const char of text) {
		if (char === '{') depth += 1;
		else if (char === '}') depth = Math.max(0, depth - 1);
		else if (depth === 0) out += char;
	}
	return out;
}

function markupOf(text: string): string {
	return withoutBraces(
		text
			.replace(/<script[\s\S]*?<\/script>/g, '')
			.replace(/<style[\s\S]*?<\/style>/g, '')
			.replace(/<!--[\s\S]*?-->/g, '')
	);
}

const components = sourceFiles(/\.svelte$/, 'src');

describe('visible text comes from nl.ts', () => {
	it('scans the pages and components of the auth flow', () => {
		const paths = components.map((file) => file.path);
		for (const wanted of [
			'src/routes/login/+page.svelte',
			'src/routes/setup/totp/+page.svelte',
			'src/routes/(app)/settings/+page.svelte',
			'src/lib/components/ErrorSummary.svelte',
			'src/lib/components/RecoveryCodes.svelte'
		]) {
			expect(paths).toContain(wanted);
		}
	});

	it('has no letters in the text between tags of any page or component', () => {
		const offenders: string[] = [];
		for (const file of components) {
			// Everything between a '>' and the next '<' is a text node once expressions are gone.
			for (const node of markupOf(file.text).split(/<[^>]*>/)) {
				if (/\p{L}/u.test(node)) offenders.push(`${file.path}: ${node.trim().slice(0, 60)}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it('has no literal accessible name, title, placeholder or alt text on any element', () => {
		const offenders: string[] = [];
		const attribute =
			/\s(aria-label|aria-description|aria-placeholder|title|placeholder|alt)\s*=\s*"([^"]*)"/g;
		for (const file of components) {
			for (const match of markupOf(file.text).matchAll(attribute)) {
				if (/\p{L}/u.test(match[2])) offenders.push(`${file.path}: ${match[1]}="${match[2]}"`);
			}
		}
		expect(offenders).toEqual([]);
	});
});

describe('messages from the server come from nl.ts', () => {
	it('puts no literal string into the message of a form response', () => {
		const offenders = sourceFiles(/\.ts$/, 'src/routes')
			.filter((file) => /\bmessage\s*:\s*['"`]/.test(file.text))
			.map((file) => file.path);
		expect(offenders).toEqual([]);
	});

	it('shows no framework or error text to the person: the error page picks Dutch copy by status', () => {
		const page = readFileSync(join(root, 'src/routes/+error.svelte'), 'utf8');
		expect(page).not.toMatch(/page\.error\??\.message\s*\}|\{\s*page\.error/);
		expect(nl.error.generic.title.length).toBeGreaterThan(0);
	});
});

describe('the failed-login messages', () => {
	it('do not reveal whether the account exists or is locked', () => {
		const reveals = /bestaat niet|onbekend|geblokkeerd|vergrendeld|te veel|account/i;
		expect(nl.login.failed).not.toMatch(reveals);
		expect(nl.login.secondFactor.failed).not.toMatch(reveals);
		expect(nl.login.failed.length).toBeGreaterThan(10);
	});
});
