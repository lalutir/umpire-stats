// A competition entered by hand works end to end: form suggestions, saving, bulk edit, the match
// list filter, the statistics filter and the drill-down. All names are fictional.
//
// The fixture, four played matches of 2026-2027:
//   n: national competition 'Heren Proefklasse'     -> national
//   x: national match without competition           -> national
//   d: district competition 'Dames Proefdistrict'   -> district
//   i: international tournament 'Proef Cup'         -> international

import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load as listLoad } from '../../src/routes/(app)/matches/+page.server';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { bulkSetClassification } from '../../src/lib/server/db/bulk-edit';
import {
	createCompetition,
	listCompetitions,
	setCompetitionArchived,
	updateCompetition
} from '../../src/lib/server/db/competitions';
import { listMatchOverview, parseListQuery } from '../../src/lib/server/db/match-list';
import { createSeason } from '../../src/lib/server/db/seasons';
import { loadStatsFacts } from '../../src/lib/server/db/stats-facts';
import { suggestions } from '../../src/lib/server/matches/form-data';
import { saveNewMatch } from '../../src/lib/server/matches/save';
import { classGroup, levelLabel } from '../../src/lib/server/stats/class-level';
import { selectMatches } from '../../src/lib/server/stats/filters';
import { parseMatchForm } from '../../src/lib/match-form';
import { drillSearch, parseStatsFilter } from '../../src/lib/stats-query';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { all, manageContext } from '../helpers/manage';
import { createTestDb, type TestDb } from '../helpers/test-db';

let t: TestDb;
let season: string;
let ids: Record<'n' | 'x' | 'd' | 'i', string>;

const NOW = '2026-09-14T10:00:00.000Z';

function save(values: Record<string, string>): string {
	const id = uuidv7();
	const form = new FormData();
	const posted = {
		id,
		scope: 'national',
		date: '2026-09-12',
		status: 'played',
		discipline: '',
		cardsGreen: '0',
		cardsYellow: '0',
		cardsRed: '0',
		...values
	};
	for (const [key, value] of Object.entries(posted)) form.set(key, value);
	const parsed = parseMatchForm(form, { dateRequired: true });
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
	saveNewMatch(t.db, parsed.data, { now: NOW, userId: 'owner' });
	return id;
}

beforeEach(() => {
	t = createTestDb();
	setAuthContext(createAuthContext({ db: t.db, config: testConfig() }));
	season = createSeason(manageContext(t), { label: '2026-2027', start: null, end: null });
	const competition = (name: string, scope: 'national' | 'district') =>
		createCompetition(manageContext(t), {
			name,
			season,
			scope,
			discipline: null,
			level: null,
			classGroup: null
		});
	competition('Heren Proefklasse', 'national');
	competition('Dames Proefdistrict', 'district');
	ids = {
		n: save({ competition: 'heren proefklasse' }),
		x: save({}),
		d: save({ competition: 'Dames  Proefdistrict' }),
		i: save({ scope: 'international', tournament: 'Proef Cup' })
	};
});
afterEach(() => {
	setAuthContext(undefined);
	t.close();
});

const competitions = () => all(t, 'SELECT name, scope FROM competition ORDER BY name');

describe('local competitions', () => {
	it('are suggested by the match form and reused when saved by name', () => {
		expect(suggestions(t.db).competitions).toEqual(['Dames Proefdistrict', 'Heren Proefklasse']);
		expect(competitions()).toEqual([
			{ name: 'Dames Proefdistrict', scope: 'district' },
			{ name: 'Heren Proefklasse', scope: 'national' },
			{ name: 'Proef Cup', scope: 'international' }
		]);
	});

	it('are reused by the bulk edit', () => {
		bulkSetClassification(
			t.db,
			{ now: () => new Date(NOW), userId: 'owner' },
			{ ids: [ids.x], competition: 'dames proefdistrict' }
		);
		expect(competitions()).toHaveLength(3);
	});

	it.each([
		['national', ['n', 'x']],
		['district', ['d']],
		['other', []],
		['international', ['i']]
	] as const)(
		'count under scope %s in the list, the statistics and the drill-down',
		(scope, keys) => {
			const expected = keys.map((key) => ids[key]).sort();
			const listed = listMatchOverview(t.db, parseListQuery(new URLSearchParams({ scope })))
				.map((item) => item.id)
				.sort();
			expect(listed).toEqual(expected);

			const filter = parseStatsFilter(new URLSearchParams({ scope }));
			expect(filter).toEqual({ scope });
			const counted = selectMatches(loadStatsFacts(t.db).matches, filter);
			expect(counted.map((fact) => fact.id).sort()).toEqual(expected);

			const { event } = fakeEvent({
				path: `/matches?${drillSearch(filter)}`,
				locals: {
					level: 'full',
					user: { id: uuidv7(), email: 'owner@example.test', totpEnabled: true },
					session: null
				}
			});
			let data;
			try {
				data = listLoad(event as never) as { matches: { id: string }[] };
			} catch (thrown) {
				if (isRedirect(thrown)) throw new Error('redirected');
				throw thrown;
			}
			expect(data.matches.map((item) => item.id).sort()).toEqual(expected);
		}
	);

	it('are found by the list filter on their name', () => {
		const query = parseListQuery(new URLSearchParams({ competition: 'Heren Proefklasse' }));
		expect(listMatchOverview(t.db, query).map((item) => item.id)).toEqual([ids.n]);
	});
});

describe('what is set on a competition', () => {
	const named = (name: string) => listCompetitions(t.db).find((row) => row.name === name)!;
	const facts = () => loadStatsFacts(t.db).matches;

	it('keeps the matches of an archived one in the list and the statistics, and reuses it', () => {
		const { id } = named('Dames Proefdistrict');
		setCompetitionArchived(manageContext(t), id, true);

		const query = parseListQuery(new URLSearchParams({ scope: 'district' }));
		expect(listMatchOverview(t.db, query).map((item) => item.id)).toEqual([ids.d]);
		expect(selectMatches(facts(), { scope: 'district' }).map((fact) => fact.id)).toEqual([ids.d]);

		save({ competition: 'dames proefdistrict' });
		expect(competitions()).toHaveLength(3);
		expect(named('Dames Proefdistrict')).toMatchObject({ archived: true, matches: 2 });
	});

	it('gives the statistics its level and group instead of those in the name', () => {
		const row = named('Dames Proefdistrict');
		const fact = () => facts().find((match) => match.id === ids.d)!;
		expect([classGroup(fact()), levelLabel(fact())]).toEqual(['Dames', null]);

		updateCompetition(manageContext(t), row.id, {
			name: row.name,
			season,
			scope: 'district',
			discipline: null,
			level: 'Topklasse',
			classGroup: 'O16'
		});

		expect([classGroup(fact()), levelLabel(fact())]).toEqual(['O16', 'Topklasse']);
		expect(selectMatches(facts(), { class: 'O16' }).map((match) => match.id)).toEqual([ids.d]);
	});
});
