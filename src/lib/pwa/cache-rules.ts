// What the service worker may keep, as small pure functions (docs/decisions/0010-offline.md).
// Only the pages below are stored, and only as complete 200 HTML documents. Relative imports only:
// the service worker bundles this file.

import { internalPathname, publicName, toPublic } from '../urls';

export const PAGE_LIMIT = 50;

/** Every build's page cache starts with this; those caches hold the owner's data. */
export const PAGES_PREFIX = 'pages-';

export async function deletePageCaches(storage: CacheStorage): Promise<void> {
	for (const name of await storage.keys()) {
		if (name.startsWith(PAGES_PREFIX)) await storage.delete(name);
	}
}

/**
 * Kept when the cache is trimmed, without a query only: they must open offline, however many
 * matches were viewed. Filtered lists are trimmed like any other page.
 */
export const CORE_PAGES: readonly string[] = ['/', '/matches', '/matches/new'].map(toPublic);

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const MATCH_PAGE = new RegExp(`^/matches/${UUID}(/edit)?$`);

/** Read by the page itself, not by the server: the stored document is the same without them. */
const CLIENT_PARAMS = ['queued', 'outbox'].map(publicName);
/** The server renders a one-off notice for these: never stored. */
const NOTICE_PARAMS = ['saved', 'already'].map(publicName);

/**
 * The same page under its Dutch address: an old bookmark or a page stored before the change.
 * The origin is prefixed, not passed as a base: a path starting with "//" must not name a host.
 */
const published = (url: URL) => new URL(url.origin + toPublic(url.pathname + url.search));

/** The key a page is stored and looked up under, or null for a page that is never kept. */
export function pageKey(url: URL): string | null {
	const key = published(url);
	if (!CORE_PAGES.includes(key.pathname) && !MATCH_PAGE.test(internalPathname(key.pathname)))
		return null;
	for (const name of [...CLIENT_PARAMS, ...NOTICE_PARAMS]) key.searchParams.delete(name);
	return key.href;
}

/** False for a URL whose response carries a one-off notice. */
export function mayStore(url: URL): boolean {
	const { searchParams } = published(url);
	return !NOTICE_PARAMS.some((name) => searchParams.has(name));
}

/** A complete page of this site: not an error, not a redirect, not data. */
export function storable(
	response: Pick<Response, 'status' | 'type' | 'redirected' | 'headers'>
): boolean {
	return (
		response.status === 200 &&
		response.type === 'basic' &&
		!response.redirected &&
		(response.headers.get('content-type') ?? '').startsWith('text/html')
	);
}

/** The keys to drop so at most PAGE_LIMIT pages stay: the oldest first, core pages never. */
export function overLimit(keys: readonly string[], limit: number = PAGE_LIMIT): string[] {
	const excess = keys.length - limit;
	if (excess <= 0) return [];
	const trimmable = keys.filter((key) => {
		const { pathname, search } = new URL(key);
		return search !== '' || !CORE_PAGES.includes(pathname);
	});
	return trimmable.slice(0, excess);
}
