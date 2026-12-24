import { describe, expect, it } from 'vitest';
import {
	COMPETITION_SCOPES,
	DISCIPLINES,
	GRADE_SOURCES,
	IMPORT_ROW_STATUSES,
	IMPORT_RUN_STATUSES,
	MATCH_ROLES,
	MATCH_SCOPES,
	MATCH_STATUSES,
	REVISION_REASONS
} from '../../src/lib/enums';
import { FEEDBACK_SOURCES } from '../../src/lib/feedback-items';
import { nl } from '../../src/lib/i18n/nl';
import { LIST_SORTS, SORT_DIRECTIONS } from '../../src/lib/server/db/match-list';

const STATS_VIEWS = [
	'overview',
	'development',
	'feedback',
	'matches',
	'people',
	'international',
	'completeness'
];

function leaves(value: unknown, path = 'nl'): [string, unknown][] {
	if (typeof value === 'object' && value !== null) {
		return Object.entries(value).flatMap(([key, child]) => leaves(child, `${path}.${key}`));
	}
	return [[path, value]];
}

describe('Dutch strings', () => {
	it('has only non-empty string values', () => {
		for (const [path, value] of leaves(nl)) {
			expect(typeof value, path).toBe('string');
			expect((value as string).trim().length, path).toBeGreaterThan(0);
		}
	});

	it('names the app', () => {
		expect(nl.app.name).toBe('KNHB Statistieken');
	});

	it('words the stale-edit and discard messages as something that can be done', () => {
		expect(nl.matches.errors.stale).toBe(
			'Deze wedstrijd is intussen gewijzigd. Open haar opnieuw via Wedstrijden en voer je wijziging daar opnieuw in.'
		);
		expect(nl.offline.discardConfirm).toContain('dat je die niet meer wilt versturen');
	});

	it('states that the project is unofficial and not affiliated with the KNHB', () => {
		expect(nl.app.tagline).toMatch(/onofficieel/i);
		expect(nl.app.tagline).toMatch(/niet verbonden/i);
		expect(nl.app.tagline).toContain('KNHB');
	});
});

// A value from the database is never shown as it is: each has a Dutch label.
describe('every enum value that a page shows has a Dutch label', () => {
	const cases: [string, readonly string[], object][] = [
		['disciplines', DISCIPLINES, nl.matches.disciplines],
		['competition scopes', COMPETITION_SCOPES, nl.matchList.scopes],
		['match scopes', MATCH_SCOPES, nl.matches.scopes],
		['roles', MATCH_ROLES, nl.matchList.roles],
		['statuses', MATCH_STATUSES, nl.matches.statuses],
		['grade sources', GRADE_SOURCES, nl.history.sources],
		['revision reasons', REVISION_REASONS, nl.history.reasons],
		['import run statuses', IMPORT_RUN_STATUSES, nl.import.status],
		['import row statuses', IMPORT_ROW_STATUSES, nl.importRefassist.rowStatus.done],
		['list sorts', LIST_SORTS, nl.matchList.sorts],
		['sort directions', SORT_DIRECTIONS, nl.matchList.directions],
		['feedback sources', FEEDBACK_SOURCES, nl.history.sources],
		['statistics views', STATS_VIEWS, nl.stats.views]
	];

	it.each(cases)('%s', (_name, values, labels) => {
		expect(Object.keys(labels)).toEqual(expect.arrayContaining([...values]));
	});
});
