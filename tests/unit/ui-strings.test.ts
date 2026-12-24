import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parse } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { nl } from '../../src/lib/i18n/nl';

// CLAUDE.md: the UI is Dutch and every string lives in src/lib/i18n/nl.ts, so English can be added
// later. These checks read the sources: no visible text and no accessible name is written into a
// page or component (the markup is parsed with the Svelte compiler), and no route puts a literal message into a form response.

const root = resolve(import.meta.dirname, '../..');

function sourceFiles(extension: RegExp, under: string): { path: string; text: string }[] {
	return readdirSync(join(root, under), { recursive: true, encoding: 'utf8' })
		.filter((name) => extension.test(name))
		.map((name) => ({
			path: `${under}/${name.split(sep).join('/')}`,
			text: readFileSync(join(root, under, name), 'utf8')
		}));
}

/** Attributes and props whose value is shown or read out. */
const SHOWN = new Set([
	'aria-label',
	'aria-description',
	'aria-placeholder',
	'aria-valuetext',
	'title',
	'alt',
	'placeholder',
	'label',
	'caption',
	'heading',
	'hint',
	'empty'
]);

type Node = { type: string; [key: string]: unknown };

const isNode = (value: unknown): value is Node =>
	typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';

const hasLetters = (value: unknown) => typeof value === 'string' && /\p{L}/u.test(value);

/**
 * The literal strings an expression can put on screen. Comparisons and the arguments of calls are
 * not followed: those strings are codes and keys, not text.
 */
function literals(node: unknown): string[] {
	if (!isNode(node)) return [];
	switch (node.type) {
		case 'Literal':
			return hasLetters(node.value) ? [node.value as string] : [];
		case 'TemplateLiteral':
			return [
				...(node.quasis as { value: { cooked: string } }[])
					.map((quasi) => quasi.value.cooked)
					.filter(hasLetters),
				...(node.expressions as Node[]).flatMap(literals)
			];
		case 'ConditionalExpression':
			return [...literals(node.consequent), ...literals(node.alternate)];
		case 'LogicalExpression':
			return [...literals(node.left), ...literals(node.right)];
		case 'BinaryExpression':
			return node.operator === '+' ? [...literals(node.left), ...literals(node.right)] : [];
		case 'TSAsExpression':
		case 'TSNonNullExpression':
		case 'TSSatisfiesExpression':
			return literals(node.expression);
		default:
			return [];
	}
}

/** Every piece of text written into the markup of a component instead of taken from nl.ts. */
function literalText(source: string): string[] {
	const offenders: string[] = [];
	const visit = (node: unknown, inContent: boolean): void => {
		if (Array.isArray(node)) {
			for (const child of node) visit(child, inContent);
			return;
		}
		if (!isNode(node)) return;
		if (node.type === 'Text') {
			if (inContent && hasLetters(node.data)) offenders.push(String(node.data).trim());
			return;
		}
		if (node.type === 'ExpressionTag') {
			if (inContent) offenders.push(...literals(node.expression));
			return;
		}
		if (node.type === 'Attribute') {
			const name = String(node.name);
			if (!SHOWN.has(name) || node.value === true) return;
			for (const part of [node.value].flat()) {
				if (!isNode(part)) continue;
				const found =
					part.type === 'Text'
						? hasLetters(part.data)
							? [String(part.data)]
							: []
						: literals(part.expression);
				offenders.push(...found.map((text) => `${name}="${text}"`));
			}
			return;
		}
		for (const [key, child] of Object.entries(node)) {
			if (key === 'fragment' || key === 'body' || key === 'fallback') visit(child, true);
			else if (key === 'attributes') visit(child, false);
			else if (typeof child === 'object') visit(child, inContent);
		}
	};
	visit(parse(source, { modern: true }).fragment, true);
	return offenders;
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

	it('has no literal text, accessible name or label in any page or component', () => {
		const offenders = components.flatMap((file) =>
			literalText(file.text).map((text) => `${file.path}: ${text.slice(0, 60)}`)
		);
		expect(offenders).toEqual([]);
	});

	it.each([
		['<p>Hello</p>'],
		['{#if a}<p>x</p>{/if}'],
		['<p>{"Hello"}</p>'],
		['<p>{open ? "Open" : text.closed}</p>'],
		['<p>{name ?? "Unknown"}</p>'],
		['<p>{`${count} matches`}</p>'],
		['<button aria-label="Close"></button>'],
		['<img alt={big ? "Large" : ""} />'],
		['<input placeholder="Search {x}" />'],
		['<Field label="Name" />'],
		['<Field hint="As on the form" />'],
		['<Select empty={"Choose one"} />'],
		['<Table caption={"Matches"} />'],
		['<Section heading="Cards"><span></span></Section>'],
		['{#each rows as row}{:else}<p>None</p>{/each}'],
		['{#snippet cell()}<td>Total</td>{/snippet}']
	])('finds the literal in %s', (source) => {
		expect(literalText(source)).not.toEqual([]);
	});

	it.each([
		['<p class="note" id="total">{nl.app.name}: {count} / {total}</p>'],
		['<p>{status === "played" ? text.played : text.other}</p>'],
		['<p>{fill(text.count, { count, kind: "cards" })}</p>'],
		['<input type="text" name="opponent" value="abc" aria-label={text.search} />'],
		['<Field label={text.name} name="name" />'],
		['<span aria-hidden="true">&times; &middot; {a} – {b}</span>'],
		['<!-- a comment --><style>p { color: red; }</style>']
	])('accepts %s', (source) => {
		expect(literalText(source)).toEqual([]);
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
