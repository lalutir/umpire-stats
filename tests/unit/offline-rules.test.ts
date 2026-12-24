import { describe, expect, it } from 'vitest';
import { mayStore, overLimit, PAGE_LIMIT, pageKey, storable } from '../../src/lib/pwa/cache-rules';
import { uuidv7 } from '../../src/lib/uuid';

const ORIGIN = 'https://knhb.example.test';
const url = (path: string) => new URL(path, ORIGIN);
const id = uuidv7();

describe('pageKey', () => {
	it.each(['/', '/matches', '/matches/new', `/matches/${id}`, `/matches/${id}/edit`])(
		'keeps %s',
		(path) => {
			expect(pageKey(url(path))).toBe(ORIGIN + path);
		}
	);

	it.each([
		'/settings',
		'/export',
		'/export/download',
		'/stats',
		'/login',
		'/logout',
		'/import',
		'/matches/bulk',
		'/matches/cards-missing',
		`/matches/${id}/extra`,
		'/api/outbox'
	])('never keeps %s', (path) => {
		expect(pageKey(url(path))).toBeNull();
	});

	it('drops the parameters only the page reads and keeps the filters', () => {
		expect(pageKey(url(`/matches/new?outbox=${id}`))).toBe(`${ORIGIN}/matches/new`);
		expect(pageKey(url(`/matches?queued=${id}`))).toBe(`${ORIGIN}/matches`);
		expect(pageKey(url(`/matches?saved=${id}`))).toBe(`${ORIGIN}/matches`);
		expect(pageKey(url('/matches?season=2026-2027'))).toBe(`${ORIGIN}/matches?season=2026-2027`);
	});

	it('never stores a page with a one-off notice', () => {
		expect(mayStore(url(`/matches?saved=${id}`))).toBe(false);
		expect(mayStore(url(`/matches/${id}/edit?already=1`))).toBe(false);
		expect(mayStore(url(`/matches?queued=${id}`))).toBe(true);
	});
});

describe('storable', () => {
	const response = (changes: Partial<Parameters<typeof storable>[0]> = {}) => ({
		status: 200,
		type: 'basic' as ResponseType,
		redirected: false,
		headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
		...changes
	});

	it('accepts a complete page and nothing else', () => {
		expect(storable(response())).toBe(true);
		expect(storable(response({ status: 503 }))).toBe(false);
		expect(storable(response({ status: 0, type: 'opaqueredirect' }))).toBe(false);
		expect(storable(response({ redirected: true }))).toBe(false);
		expect(storable(response({ headers: new Headers({ 'content-type': 'text/plain' }) }))).toBe(
			false
		);
	});
});

describe('overLimit', () => {
	const core = [`${ORIGIN}/`, `${ORIGIN}/matches`, `${ORIGIN}/matches/new`];
	const matchPage = () => `${ORIGIN}/matches/${uuidv7()}`;

	it('drops the oldest pages above the limit, never the core pages', () => {
		const viewed = Array.from({ length: PAGE_LIMIT }, matchPage);
		expect(overLimit([...core, ...viewed.slice(core.length)])).toEqual([]);
		expect(overLimit([...core, ...viewed])).toEqual(viewed.slice(0, core.length));
	});

	it('trims filtered lists like any other page, so they cannot crowd out viewed matches', () => {
		const filtered = Array.from({ length: PAGE_LIMIT }, (_, i) => `${ORIGIN}/matches?page=x${i}`);
		const keys = [...core, ...filtered, matchPage()];
		const dropped = overLimit(keys);
		expect(dropped).toEqual(filtered.slice(0, keys.length - PAGE_LIMIT));
		expect(keys.length - dropped.length).toBe(PAGE_LIMIT);
	});
});
