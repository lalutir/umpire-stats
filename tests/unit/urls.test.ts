import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseListQuery } from '../../src/lib/server/db/match-list';
import { decisionsFrom, decisionsToSearch } from '../../src/lib/server/import/decisions';
import { drillSearch, parseDrill, parseStatsFilter } from '../../src/lib/stats-query';
import {
	ACTION,
	DECISIONS,
	internalPathname,
	internalQuery,
	legacyRedirect,
	PAGES,
	PARAMS,
	toPublic
} from '../../src/lib/urls';

const ID = '0192b3a4-0000-7000-8000-000000000001';
const root = resolve(import.meta.dirname, '../../src/routes');

function files(name: RegExp): string[] {
	return readdirSync(root, { recursive: true, encoding: 'utf8' })
		.filter((file) => name.test(file))
		.map((file) => join(root, file));
}

const asUrl = (address: string) => new URL(address, 'https://knhb.example.test');

describe('the table', () => {
	it('has every page and endpoint of the app, apart from what stays as it is', () => {
		const stats = ['development', 'feedback', 'matches', 'people', 'international', 'completeness'];
		const routes = files(/\+(page\.svelte|server\.ts)$/)
			.map((file) => relative(root, file).split(sep).slice(0, -1))
			.map((parts) => '/' + parts.filter((part) => !part.startsWith('(')).join('/'))
			.filter((path) => path !== '/healthz' && !path.startsWith('/api/'))
			.flatMap((path) =>
				path === '/stats/[view]'
					? stats.map((view) => `/stats/${view}`)
					: [path.replace(/\[\w+\]/, ':id')]
			);
		expect(PAGES.map(([old]) => old).sort()).toEqual(routes.sort());
	});

	it('covers every named form action', () => {
		const named = new Set<string>();
		for (const file of files(/\+page\.server\.ts$/)) {
			const source = readFileSync(file, 'utf8');
			const actions = /export const actions: Actions = \{\n([\s\S]*?)\n\};/.exec(source)?.[1] ?? '';
			// a key written as a plain word would be an English action in the address
			expect(actions, file).not.toMatch(/^\t(?!default:)\w+:/m);
			for (const [, name] of actions.matchAll(/^\t\[ACTION\.(\w+)\]:/gm)) named.add(name);
		}
		expect([...named].sort()).toEqual(Object.keys(ACTION).sort());
	});

	it('is one to one: no Dutch name or value can be read as another', () => {
		const unique = (list: string[]) => expect(new Set(list).size).toBe(list.length);
		unique(PAGES.map(([, moved]) => moved));
		unique(Object.values(ACTION));
		// `bron` is the parameter of `source`, both as a filter and in a merge
		unique(Object.values(PARAMS).map((entry) => entry.name));
		unique(Object.values(DECISIONS).map((entry) => entry.name));
		for (const [en, { name, values }] of Object.entries(PARAMS)) {
			if (name !== en) expect(Object.keys(PARAMS), name).not.toContain(name);
			const dutch = Object.values(values ?? {});
			unique(dutch);
			for (const value of dutch) expect(Object.keys(values ?? {}), value).not.toContain(value);
		}
	});
});

describe('toPublic and back', () => {
	const cases: [string, string][] = [
		['/', '/'],
		['/login?redirectTo=%2Fsettings', '/inloggen?verder=%2Finstellingen'],
		['/matches/new', '/wedstrijden/nieuw'],
		['/feedback/new', '/feedback/nieuw'],
		[`/matches/${ID}/edit?already=1`, `/wedstrijden/${ID}/bewerken?bestaat=1`],
		[`/matches/${ID}?done=restored`, `/wedstrijden/${ID}?klaar=hersteld`],
		[
			'/matches?status=played&sort=date&dir=desc',
			'/wedstrijden?status=gespeeld&sorteer=datum&richting=aflopend'
		],
		['/matches?competition=Heren+-+1e+klasse#x', '/wedstrijden?competitie=Heren+-+1e+klasse#x'],
		[
			'/stats/people?discipline=indoor&scope=national',
			'/statistieken/coaches?discipline=zaal&niveau=landelijk'
		],
		[`/stats/colleagues/${ID}`, `/statistieken/collegas/${ID}`],
		['/import/excel/' + ID + '/report', '/importeren/excel/' + ID + '/rapport'],
		['/teams?done=3', '/teams?klaar=3'],
		['?/save', '?/opslaan'],
		[`?/merge&source=${ID}&target=${ID}`, `?/samenvoegen&bron=${ID}&doel=${ID}`],
		[
			'/import/x?grade.0123456789ab.home_team=replace&name.0123456789ab=new',
			'/importeren/x?cijfer.0123456789ab.thuisploeg=vervangen&naam.0123456789ab=nieuw'
		]
	];

	it.each(cases)('%s is %s', (internal, published) => {
		expect(toPublic(internal)).toBe(published);
		expect(toPublic(published)).toBe(published);
	});

	it.each(cases.filter(([internal]) => internal.startsWith('/')))(
		'reads %s back from the Dutch address',
		(internal) => {
			const published = asUrl(toPublic(internal));
			expect(internalPathname(published.pathname)).toBe(asUrl(internal).pathname);
			const expected = new URLSearchParams(asUrl(internal).search);
			// the value of redirectTo stays Dutch: safeRedirect takes either
			if (expected.has('redirectTo')) return;
			expect([...internalQuery(published.searchParams)]).toEqual([...expected]);
		}
	);

	it('leaves data, assets, ids, dates and typed text alone', () => {
		for (const path of [
			'/api/outbox?season=1',
			'/healthz',
			'/robots.txt',
			'/manifest.webmanifest',
			'/service-worker.js',
			'/_app/version.json',
			'/icons/icon.svg',
			'/nothing'
		]) {
			expect(toPublic(path)).toBe(path);
		}
		expect(toPublic('/stats?from=2026-09-01')).toBe('/statistieken?van=2026-09-01');
		expect(toPublic('/matches?competition=played')).toBe('/wedstrijden?competitie=played');
	});

	it('does not map a static segment onto an id', () => {
		expect(internalPathname('/wedstrijden/new')).toBe('/wedstrijden/new');
		expect(internalPathname('/importeren/excel')).toBe('/import/excel');
		expect(internalPathname('/wedstrijden/nieuw')).toBe('/matches/new');
	});

	it('selects the same matches through the parsers', () => {
		const list =
			'season=' +
			ID +
			'&discipline=outdoor&scope=other&role=umpire&status=cancelled&sort=partner&dir=asc&deleted=1';
		const published = asUrl(toPublic(`/matches?${list}`));
		expect(parseListQuery(internalQuery(published.searchParams))).toEqual(
			parseListQuery(new URLSearchParams(list))
		);
		const drill = drillSearch(
			{ scope: 'international', class: 'unknown', from: '2026-01-01' },
			{ has: 'cardscore', missing: 'partner', source: 'away_team', coach: 'unknown', side: 'away' }
		);
		const read = internalQuery(asUrl(toPublic(`/matches?${drill}`)).searchParams);
		expect(parseDrill(read)).toEqual(parseDrill(new URLSearchParams(drill)));
		expect(parseStatsFilter(read)).toEqual(parseStatsFilter(new URLSearchParams(drill)));
	});

	it('brings every import decision back', () => {
		const decisions = decisionsFrom(
			Object.entries({
				'name.0123456789ab': ID,
				'link.0123456789ac': 'new',
				'grade.0123456789ad.self': 'replace',
				'row.0123456789ae': 'apply',
				'cancel.0123456789af': 'apply',
				'scope.0123456789b0': 'other',
				'comp.0123456789b1': 'Beker',
				'round.0123456789b2': 'Finale'
			})
		);
		const published = toPublic(`/import/x?${decisionsToSearch(decisions)}`);
		expect(decisionsFrom(internalQuery(asUrl(published).searchParams).entries())).toEqual(
			decisions
		);
	});
});

describe('legacyRedirect', () => {
	it('does not grow without bound on nested redirectTo parameters', () => {
		const search = '?' + 'redirectTo=/?'.repeat(1000);
		const target = legacyRedirect({ pathname: '/matches', search });
		expect(target!.length).toBeLessThan(2 * search.length);
	});

	it.each([
		['/matches', '/wedstrijden'],
		['/login', '/inloggen'],
		['/logout', '/uitloggen'],
		['/matches?season=x', '/wedstrijden?seizoen=x'],
		['/wedstrijden?season=x', '/wedstrijden?seizoen=x'],
		['/teams?source=a', '/teams?bron=a'],
		['/teams?/merge&source=a', '/teams?/samenvoegen&bron=a'],
		['/inloggen?/password', '/inloggen?/wachtwoord']
	])('moves %s to %s', (from, to) => {
		expect(legacyRedirect(asUrl(from))).toBe(to);
	});

	it.each([
		'/',
		'/teams',
		'/wedstrijden',
		'/wedstrijden?seizoen=x&sorteer=datum',
		'/inloggen?/wachtwoord',
		'/api/outbox',
		'/healthz',
		'/does-not-exist?season=1',
		'//matches',
		'//evil.example/matches'
	])('leaves %s', (address) => {
		const url = new URL('https://knhb.example.test' + address);
		expect(legacyRedirect(url)).toBeNull();
	});

	it('never answers with a path that leaves the site', () => {
		for (const address of [
			'/matches/%2F%2Fevil.example',
			'/matches/..%2f..%2fevil.example/edit',
			'/matches/\\evil.example',
			'/login?redirectTo=//evil.example',
			'/login?redirectTo=https://evil.example'
		]) {
			const target = legacyRedirect(new URL('https://knhb.example.test' + address));
			if (target === null) continue;
			expect(target, address).toMatch(/^\/(?![/\\])/);
			expect(asUrl(target).origin).toBe('https://knhb.example.test');
		}
	});
});

describe('every old page address', () => {
	const moved = PAGES.filter(([old, dutch]) => old !== dutch).map(([old, dutch]) => [
		old.replace(':id', ID),
		dutch.replace(':id', ID)
	]);

	it.each(moved)('%s moves to %s and keeps its query', (old, dutch) => {
		expect(legacyRedirect(asUrl(old))).toBe(dutch);
		expect(legacyRedirect(asUrl(`${old}?season=x`))).toBe(`${dutch}?seizoen=x`);
		expect(legacyRedirect(asUrl(dutch))).toBeNull();
	});

	// A match waiting on the device from before the change is reopened through the old address.
	it('reopens an unsynced match from before the change', () => {
		const target = legacyRedirect(asUrl(`/matches/new?outbox=${ID}`))!;
		expect(target).toBe(`/wedstrijden/nieuw?concept=${ID}`);
		expect(internalQuery(asUrl(target).searchParams).get('outbox')).toBe(ID);
	});
});
