// The Dutch names in the address bar, all in one place (docs/decisions/0013-dutch-urls.md).
//
// Route folders, parsers and database values stay English. `toPublic` translates an internal URL
// into the one the person sees; `internalPathname` (the reroute hook) and `internalQuery` (every
// server read of the query string) translate back; `legacyRedirect` answers the old English
// addresses. Ids, dates, numbers and typed text pass through.
//
// Plain data and string functions, no imports: the service worker bundles this file.

/** [internal, public]. ':id' is one dynamic segment. */
export const PAGES: ReadonlyArray<readonly [string, string]> = [
	['/', '/'],
	['/login', '/inloggen'],
	['/logout', '/uitloggen'],
	['/setup/totp', '/instellen/totp'],
	['/settings', '/instellingen'],
	['/export', '/exporteren'],
	['/export/download', '/exporteren/downloaden'],
	['/matches', '/wedstrijden'],
	['/matches/new', '/wedstrijden/nieuw'],
	['/matches/bulk', '/wedstrijden/bulkbewerken'],
	['/matches/cards-missing', '/wedstrijden/kaarten-aanvullen'],
	['/matches/:id', '/wedstrijden/:id'],
	['/matches/:id/edit', '/wedstrijden/:id/bewerken'],
	['/feedback', '/feedback'],
	['/feedback/new', '/feedback/nieuw'],
	['/feedback/:id', '/feedback/:id'],
	['/report', '/seizoensverslag'],
	['/stats', '/statistieken'],
	['/stats/development', '/statistieken/ontwikkeling'],
	['/stats/feedback', '/statistieken/feedback'],
	['/stats/matches', '/statistieken/wedstrijden'],
	['/stats/people', '/statistieken/coaches'],
	['/stats/international', '/statistieken/internationaal'],
	['/stats/completeness', '/statistieken/volledigheid'],
	['/stats/colleagues/:id', '/statistieken/collegas/:id'],
	['/import', '/importeren'],
	['/import/excel', '/importeren/excel'],
	['/import/refassist', '/importeren/refassist'],
	['/import/report', '/importeren/toernooirapport'],
	['/import/:id', '/importeren/:id'],
	['/import/excel/:id', '/importeren/excel/:id'],
	['/import/excel/:id/report', '/importeren/excel/:id/rapport'],
	['/import/refassist/:id', '/importeren/refassist/:id'],
	['/import/report/:id', '/importeren/toernooirapport/:id'],
	['/seasons', '/seizoenen'],
	['/competitions', '/competities'],
	['/competitions/split', '/competities/splitsen'],
	['/competitions/:id', '/competities/:id'],
	['/tournaments', '/toernooien'],
	['/tournaments/suggestions', '/toernooien/voorstellen'],
	['/tournaments/:id', '/toernooien/:id'],
	['/teams', '/teams'],
	['/venues', '/locaties']
];

/** PAGES split into segments, per side. */
const SEGMENTS = PAGES.map((pair) => pair.map((path) => path.slice(1).split('/')));

type Values = Readonly<Record<string, string>>;

const DISCIPLINE: Values = { outdoor: 'veld', indoor: 'zaal' };
const SCOPE: Values = { national: 'landelijk', international: 'internationaal', other: 'overig' };
const NOT_KNOWN: Values = { unknown: 'onbekend' };
const SOURCE: Values = {
	self: 'zelf',
	partner: 'collega',
	home_team: 'thuisploeg',
	away_team: 'uitploeg',
	other: 'overig',
	manual: 'handmatig',
	refassist_pdf: 'refassist-pdf'
};

/** Query parameters: the public name, and the values that are English words. */
export const PARAMS: Readonly<Record<string, { name: string; values?: Values }>> = {
	season: { name: 'seizoen' },
	discipline: { name: 'discipline', values: DISCIPLINE },
	competition: { name: 'competitie' },
	scope: { name: 'niveau', values: SCOPE },
	team: { name: 'team' },
	venue: { name: 'locatie' },
	partner: { name: 'collega' },
	role: { name: 'rol', values: { umpire: 'scheidsrechter', other: 'overig' } },
	status: {
		name: 'status',
		values: { played: 'gespeeld', scheduled: 'gepland', cancelled: 'afgelast' }
	},
	deleted: { name: 'verwijderd' },
	sort: {
		name: 'sorteer',
		values: { date: 'datum', season: 'seizoen', competition: 'competitie', partner: 'collega' }
	},
	dir: { name: 'richting', values: { asc: 'oplopend', desc: 'aflopend' } },
	saved: { name: 'opgeslagen' },
	stat: { name: 'selectie' },
	class: { name: 'klasse', values: NOT_KNOWN },
	from: { name: 'van' },
	to: { name: 'tot' },
	club: { name: 'club' },
	dseason: { name: 'dseizoen' },
	dclass: { name: 'dklasse', values: NOT_KNOWN },
	ddiscipline: { name: 'ddiscipline', values: { ...DISCIPLINE, ...NOT_KNOWN } },
	side: { name: 'kant', values: { home: 'thuis', away: 'uit' } },
	score: { name: 'score' },
	norm: { name: 'genormaliseerd' },
	has: {
		name: 'met',
		values: {
			cards: 'kaarten',
			grade: 'cijfer',
			comp: 'competitie',
			partner: 'collega',
			items: 'onderdelen',
			date: 'datum',
			kickoff: 'aanvangstijd',
			venue: 'locatie',
			cardscore: 'kaartscore',
			teamresult: 'ploegresultaat',
			calibration: 'kalibratie',
			note: 'notitie',
			bothteams: 'beideploegen',
			round: 'ronde'
		}
	},
	cards: {
		name: 'kaarten',
		values: { none: 'geen', any: 'alle', green: 'groen', yellow: 'geel', red: 'rood' }
	},
	maxcards: { name: 'maxkaarten' },
	source: { name: 'bron', values: SOURCE },
	comp: { name: 'dcompetitie', values: NOT_KNOWN },
	round: { name: 'ronde' },
	level: { name: 'speelniveau', values: NOT_KNOWN },
	tseason: { name: 'tseizoen' },
	tcomp: { name: 'tcompetitie' },
	dscope: { name: 'dniveau', values: SCOPE },
	item: { name: 'onderdeel' },
	pair: { name: 'paar', values: SOURCE },
	result: { name: 'resultaat', values: { won: 'gewonnen', drawn: 'gelijk', lost: 'verloren' } },
	diff: { name: 'verschil' },
	outcome: { name: 'uitkomst', values: { home: 'thuis', draw: 'gelijk', away: 'uit' } },
	month: { name: 'maand' },
	day: { name: 'dag' },
	days: { name: 'dagen', values: { multi: 'meerdere' } },
	weekday: { name: 'weekdag' },
	hour: { name: 'uur' },
	hall: { name: 'zaal' },
	vs1: { name: 'tegen1' },
	vs2: { name: 'tegen2' },
	coach: { name: 'coach', values: NOT_KNOWN },
	cat: { name: 'categorie', values: NOT_KNOWN },
	missing: {
		name: 'ontbreekt',
		values: {
			cards: 'kaarten',
			colleague: 'collega',
			self: 'zelf',
			partner: 'collegaformulier',
			home_team: 'thuisploeg',
			away_team: 'uitploeg'
		}
	},
	nq: { name: 'notitiezoek' },
	nsrc: { name: 'notitiebron', values: SOURCE },
	overall: { name: 'totaalcijfer' },
	rfrom: { name: 'reeksvan' },
	rto: { name: 'reekstot' },
	q: { name: 'zoek' },
	empty: { name: 'leeg' },
	page: { name: 'pagina' },
	done: {
		name: 'klaar',
		values: {
			saved: 'opgeslagen',
			created: 'aangemaakt',
			archived: 'gearchiveerd',
			unarchived: 'teruggehaald',
			deleted: 'verwijderd',
			undeleted: 'teruggezet',
			restored: 'hersteld',
			unchanged: 'ongewijzigd'
		}
	},
	queued: { name: 'wachtrij' },
	outbox: { name: 'concept' },
	already: { name: 'bestaat' },
	failed: { name: 'mislukt' },
	rolled: { name: 'overgenomen' },
	redirectTo: { name: 'verder' },
	section: {
		name: 'sectie',
		values: {
			period: 'periode',
			matches: 'wedstrijden',
			tournaments: 'toernooien',
			grades: 'cijfers',
			cards: 'kaarten',
			points: 'ontwikkelpunten',
			summary: 'samenvatting'
		}
	},
	quotes: { name: 'citaten' },
	names: { name: 'namen' },
	// merging teams or venues: `source` (above) and `target` are ids there
	target: { name: 'doel' }
};

/** The fields of an import preview, `<kind>.<ref>` and `grade.<ref>.<source>`, in its address. */
export const DECISIONS: Readonly<Record<string, { name: string; values?: Values }>> = {
	name: { name: 'naam', values: { new: 'nieuw' } },
	link: { name: 'koppeling', values: { new: 'nieuw', none: 'geen' } },
	grade: { name: 'cijfer', values: { keep: 'behouden', replace: 'vervangen' } },
	note: { name: 'notitie', values: { keep: 'behouden', replace: 'vervangen' } },
	row: { name: 'rij', values: { new: 'nieuw', apply: 'toepassen' } },
	cancel: { name: 'afgelasten', values: { apply: 'toepassen' } },
	scope: { name: 'niveau', values: SCOPE },
	comp: { name: 'competitie' },
	round: { name: 'ronde' },
	event: { name: 'toernooidag', values: { none: 'geen', new: 'nieuw' } },
	ename: { name: 'toernooinaam' }
};

/** Form action names (`?/name`). */
export const ACTION = {
	password: 'wachtwoord',
	code: 'code',
	confirm: 'bevestigen',
	refresh: 'vernieuwen',
	discard: 'weggooien',
	undo: 'terugdraaien',
	upload: 'uploaden',
	create: 'aanmaken',
	save: 'opslaan',
	archive: 'archiveren',
	unarchive: 'terughalen',
	apply: 'toepassen',
	none: 'geen',
	merge: 'samenvoegen',
	dates: 'datums',
	rollover: 'overnemen',
	revoke: 'intrekken',
	revokeOthers: 'andereIntrekken',
	regenerate: 'nieuweCodes',
	delete: 'verwijderen',
	undelete: 'terugzetten',
	restore: 'herstellen',
	point: 'ontwikkelpunt',
	addDay: 'dag-toevoegen',
	saveDay: 'dag-opslaan',
	deleteDay: 'dag-verwijderen',
	saveNote: 'dagnotitie'
} as const;

/** Anchors in the address: section ids of the pages. */
export const ANCHOR = {
	main: 'inhoud',
	results: 'resultaten',
	confirm: 'bevestiging',
	list: 'wedstrijdlijst',
	teams: 'teams',
	scorelines: 'uitslagen',
	cards: 'kaarten',
	grades: 'cijfers',
	competitions: 'competities',
	colleagues: 'collegas',
	items: 'onderdelen',
	trend: 'trend',
	calibration: 'kalibratie',
	progression: 'voortgang',
	bests: 'records',
	feedback: 'feedback',
	teamFeedback: 'ploegbeoordeling',
	character: 'wedstrijdbeeld',
	venues: 'locaties',
	rhythm: 'ritme',
	rematches: 'herontmoetingen',
	rounds: 'rondes',
	coaches: 'coaches',
	international: 'internationaal',
	completeness: 'volledigheid'
} as const;

/** Paths that are never translated: data, assets and what machines fetch. */
const UNTOUCHED =
	/^\/(api|_app|icons)(\/|$)|^\/(healthz|robots\.txt|manifest\.webmanifest|service-worker\.js)$/;

type Side = 0 | 1;

/** The longest way back after logging in that is followed (safeRedirect) or translated. */
export const MAX_REDIRECT = 512;

/**
 * True for a segment that is a page of its own beside a ':id' (`new`, `nieuw`, `excel`), in either
 * language: it is never taken for an id.
 */
function isStaticSibling(prefix: readonly string[], segment: string): boolean {
	return SEGMENTS.some(
		(pair) =>
			pair.some((parts) => prefix.every((part, i) => parts[i] === part)) &&
			pair.some((parts) => parts[prefix.length] === segment)
	);
}

/** The path in the other language, or null when it is not one of the pages. */
function translatePath(pathname: string, from: Side): string | null {
	const parts = pathname.slice(1).split('/');
	for (const [index, pair] of PAGES.entries()) {
		const pattern = SEGMENTS[index][from];
		if (pattern.length !== parts.length) continue;
		const ids: string[] = [];
		const matches = pattern.every((wanted, i) => {
			if (wanted !== ':id') return wanted === parts[i];
			if (!parts[i] || isStaticSibling(pattern.slice(0, i), parts[i])) return false;
			ids.push(parts[i]);
			return true;
		});
		if (matches) return pair[from === 0 ? 1 : 0].replace(':id', () => ids[0]);
	}
	return null;
}

const lookup = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
	Object.hasOwn(table, key) ? table[key] : undefined;

/** The public name of a query parameter. */
export function publicName(name: string): string {
	return lookup(PARAMS, name)?.name ?? name;
}

/** The public form of a value of the (internal) parameter `name`. */
export function publicValue(name: string, value: string): string {
	const values = lookup(PARAMS, name)?.values;
	return (values && lookup(values, value)) ?? value;
}

const reverse = (values: Values | undefined, value: string): string =>
	Object.entries(values ?? {}).find(([, nl]) => nl === value)?.[0] ?? value;

function publicPair(name: string, value: string): [string, string] {
	if (name.startsWith('/')) {
		return [`/${lookup<string>(ACTION, name.slice(1)) ?? name.slice(1)}`, value];
	}
	const [kind, ...rest] = name.split('.');
	const decision = rest.length > 0 ? lookup(DECISIONS, kind) : undefined;
	if (decision) {
		const [ref, source] = rest;
		const parts = [decision.name, ref, ...(source ? [lookup(SOURCE, source) ?? source] : [])];
		return [parts.join('.'), (decision.values && lookup(decision.values, value)) ?? value];
	}
	// After logging in the person goes on to this address: it is shown in theirs too. The length
	// limit also bounds the recursion: each nested redirectTo encodes the inner ones once more.
	if (name === 'redirectTo' && value.length <= MAX_REDIRECT && /^\/(?!\/)/.test(value)) {
		return [publicName(name), toPublic(value)];
	}
	return [publicName(name), publicValue(name, value)];
}

function internalPair(name: string, value: string): [string, string] {
	const [kind, ...rest] = name.split('.');
	if (rest.length > 0) {
		const found = Object.entries(DECISIONS).find(([, entry]) => entry.name === kind);
		if (found) {
			const [en, entry] = found;
			const [ref, source] = rest;
			const parts = [en, ref, ...(source ? [reverse(SOURCE, source)] : [])];
			return [parts.join('.'), reverse(entry.values, value)];
		}
	}
	const found = Object.entries(PARAMS).find(([, entry]) => entry.name === name);
	return found ? [found[0], reverse(found[1].values, value)] : [name, value];
}

/** A query string as the server's parsers know it. Unknown names pass through. */
export function internalQuery(params: URLSearchParams): URLSearchParams {
	return new URLSearchParams([...params].map(([name, value]) => internalPair(name, value)));
}

/** The query (without '?') in public names. A part that stays the same keeps its encoding. */
function publicSearch(search: string): string {
	return search
		.split('&')
		.map((segment) => {
			const [pair] = new URLSearchParams(segment);
			if (!pair) return segment;
			const [name, value] = publicPair(...pair);
			if (name === pair[0] && value === pair[1]) return segment;
			// an action is written without '=': ?/opslaan
			if (name.startsWith('/')) return value ? `${name}=${encodeURIComponent(value)}` : name;
			return new URLSearchParams([[name, value]]).toString();
		})
		.join('&');
}

/**
 * The address the person sees for an internal one (path, query and fragment; or only a query such
 * as `?/save`). Idempotent: a public address comes back as it is.
 */
export function toPublic(url: string): string {
	const [, path, search, hash] = /^([^?#]*)(\?[^#]*)?(#.*)?$/s.exec(url) ?? ['', url];
	if (UNTOUCHED.test(path)) return url;
	const translated = path ? (translatePath(path, 0) ?? path) : path;
	return translated + (search ? `?${publicSearch(search.slice(1))}` : '') + (hash ?? '');
}

/** The route behind a public path (the reroute hook); any other path comes back unchanged. */
export function internalPathname(pathname: string): string {
	return translatePath(pathname, 1) ?? pathname;
}

/**
 * Where an old address moved to, or null when there is nothing to move: not a page of this app, or
 * already in Dutch. The result is a path on this site and never starts with '//'.
 */
export function legacyRedirect({
	pathname,
	search
}: Pick<URL, 'pathname' | 'search'>): string | null {
	if (translatePath(pathname, 0) === null && translatePath(pathname, 1) === null) return null;
	const current = pathname + search;
	const target = toPublic(current);
	return target === current ? null : target;
}
