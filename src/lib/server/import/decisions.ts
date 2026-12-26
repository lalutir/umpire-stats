// What the owner decided on the preview page, read from form fields or from the query string of the
// preview URL. Field names:
//   name.<12 hex>              'new', or the id of the candidate the printed name is another spelling of
//   link.<12 hex>              the id of the Excel match the forms of that match belong to ('' = a new match)
//   grade.<12 hex>.<source>    'keep' or 'replace' when the match already has a different grade
//   note.<12 hex>              'keep' or 'replace' when the form's note differs from a hand-edited one
//   row.<12 hex>               Excel runs, one radio group per sheet row: 'apply' (write a shifted row),
//                              'new' (no link, a new match) or the id of the match to link the row to
// RefAssist runs also use row.<ref> = 'apply' (write the differences, or include a skipped card) and:
//   link.<ref>                 the id of the match the card belongs to, or 'new' ('' = untouched
//                              default beside Excel matches only, ignored)
//   cancel.<ref>               'apply': set a match that is gone from the page to cancelled
//   scope.<ref>                national, district or other, for a new competition
//   comp.<ref>, round.<ref>    the corrected split of a competition text ('' round = no round)
// Tournament report runs use link.<ref> = the match of an assignment, or 'none' (do not import), and
// note.<ref>.
// PDF and RefAssist runs also use:
//   event.<ref>                'none', 'new' or a tournament id for the match
//   ename.<ref>                the name of a tournament the run creates, per proposal
// Anything that does not fit is ignored: a stale or hand-edited URL falls back to the safe default
// (a new person, a new match, keep the existing grade), it never fails the page.

import { COMPETITION_SCOPES, GRADE_SOURCES, type CompetitionScope } from '../../enums';
import { MAX_NAME, MAX_SHORT } from '../../match-form';
import { cleanName } from '../../names';
import { isUuidV7 } from '../../uuid';
import type { Decisions } from './types';

const REF = /^[0-9a-f]{12}$/;
const LOCAL_SCOPES = COMPETITION_SCOPES.filter((scope) => scope !== 'international');

export function decisionsFrom(entries: Iterable<[string, unknown]>): Decisions {
	const decisions: Decisions = { names: {}, links: {}, grades: {} };
	for (const [key, value] of entries) {
		if (typeof value !== 'string' || key.length > 64) continue;
		const [kind, ref, extra, ...rest] = key.split('.');
		if (rest.length > 0 || !REF.test(ref ?? '')) continue;
		if (kind === 'name' && extra === undefined) {
			// 'new' is kept: for some names an existing record is pre-selected (resolveName).
			if (value === 'new' || isUuidV7(value)) decisions.names[ref] = value;
		} else if (kind === 'link' && extra === undefined) {
			if (isUuidV7(value)) decisions.links[ref] = value;
			else if (value === 'new') (decisions.fresh ??= {})[ref] = true;
			else if (value === 'none') (decisions.skip ??= {})[ref] = true;
		} else if (kind === 'cancel' && extra === undefined) {
			if (value === 'apply') (decisions.cancel ??= {})[ref] = true;
		} else if (kind === 'scope' && extra === undefined) {
			if ((LOCAL_SCOPES as string[]).includes(value)) {
				(decisions.scope ??= {})[ref] = value as CompetitionScope;
			}
		} else if ((kind === 'comp' || kind === 'round') && extra === undefined) {
			const text = cleanName(value);
			// An empty name is no correction; an empty round removes a wrong one. The limits are those
			// of the match form, so that the match can still be saved there.
			const max = kind === 'comp' ? MAX_NAME : MAX_SHORT;
			if (text.length <= max && (text || kind === 'round')) (decisions[kind] ??= {})[ref] = text;
		} else if (kind === 'event' && extra === undefined) {
			if (value === 'none' || value === 'new' || isUuidV7(value)) {
				(decisions.events ??= {})[ref] = value;
			}
		} else if (kind === 'ename' && extra === undefined) {
			const text = cleanName(value);
			if (text && text.length <= MAX_NAME) (decisions.eventNames ??= {})[ref] = text;
		} else if (kind === 'grade' && (GRADE_SOURCES as readonly string[]).includes(extra ?? '')) {
			if (value === 'replace') decisions.grades[`${ref}:${extra}`] = 'replace';
		} else if (kind === 'note' && extra === undefined) {
			if (value === 'replace') (decisions.notes ??= {})[ref] = 'replace';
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
	for (const ref of Object.keys(decisions.notes ?? {})) search.set(`note.${ref}`, 'replace');
	for (const [ref, value] of Object.entries(decisions.rows ?? {})) search.set(`row.${ref}`, value);
	for (const ref of Object.keys(decisions.fresh ?? {})) search.set(`link.${ref}`, 'new');
	for (const ref of Object.keys(decisions.skip ?? {})) search.set(`link.${ref}`, 'none');
	for (const [ref, value] of Object.entries(decisions.events ?? {})) {
		search.set(`event.${ref}`, value);
	}
	for (const [ref, value] of Object.entries(decisions.eventNames ?? {})) {
		search.set(`ename.${ref}`, value);
	}
	for (const ref of Object.keys(decisions.cancel ?? {})) search.set(`cancel.${ref}`, 'apply');
	for (const key of ['scope', 'comp', 'round'] as const) {
		for (const [ref, value] of Object.entries(decisions[key] ?? {})) {
			search.set(`${key}.${ref}`, value);
		}
	}
	return search;
}
