// What the owner decided on the preview page, read from form fields or from the query string of the
// preview URL. Field names:
//   name.<12 hex>              'new', or the id of the candidate the printed name is another spelling of
//   link.<12 hex>              the id of the Excel match the forms of that match belong to ('' = a new match)
//   grade.<12 hex>.<source>    'keep' or 'replace' when the match already has a different grade
//   row.<12 hex>               Excel runs, one radio group per sheet row: 'apply' (write a shifted row),
//                              'new' (no link, a new match) or the id of the match to link the row to
// Anything that does not fit is ignored: a stale or hand-edited URL falls back to the safe default
// (a new person, a new match, keep the existing grade), it never fails the page.

import { GRADE_SOURCES } from '../../enums';
import { isUuidV7 } from '../../uuid';
import type { Decisions } from './types';

const REF = /^[0-9a-f]{12}$/;

export function decisionsFrom(entries: Iterable<[string, unknown]>): Decisions {
	const decisions: Decisions = { names: {}, links: {}, grades: {} };
	for (const [key, value] of entries) {
		if (typeof value !== 'string' || key.length > 64) continue;
		const [kind, ref, extra, ...rest] = key.split('.');
		if (rest.length > 0 || !REF.test(ref ?? '')) continue;
		if (kind === 'name' && extra === undefined) {
			if (value === 'new') continue; // the default
			if (isUuidV7(value)) decisions.names[ref] = value;
		} else if (kind === 'link' && extra === undefined) {
			if (isUuidV7(value)) decisions.links[ref] = value;
		} else if (kind === 'grade' && (GRADE_SOURCES as readonly string[]).includes(extra ?? '')) {
			if (value === 'replace') decisions.grades[`${ref}:${extra}`] = 'replace';
		} else if (kind === 'row' && extra === undefined) {
			if (value === 'apply' || value === 'new') (decisions.rows ??= {})[ref] = value;
			else if (isUuidV7(value)) decisions.links[ref] = value;
		}
	}
	return decisions;
}

/** The decisions as query parameters of the preview URL (defaults are left out). */
export function decisionsToSearch(decisions: Decisions): URLSearchParams {
	const search = new URLSearchParams();
	for (const [ref, id] of Object.entries(decisions.names)) search.set(`name.${ref}`, id);
	for (const [ref, id] of Object.entries(decisions.links)) search.set(`link.${ref}`, id);
	for (const [key, value] of Object.entries(decisions.grades)) {
		if (value !== 'replace') continue;
		const [ref, source] = key.split(':');
		search.set(`grade.${ref}.${source}`, 'replace');
	}
	for (const [ref, value] of Object.entries(decisions.rows ?? {})) search.set(`row.${ref}`, value);
	return search;
}
