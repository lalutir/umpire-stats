// The statistics against a real database: what the loader counts, the shoot-out flag from an
// imported row, and that every linked number opens a match list with exactly the matches behind it.
// All names are fictional.

import { isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load as listLoad } from '../../src/routes/(app)/matches/+page.server';
import { load as statsLoad } from '../../src/routes/(app)/stats/+page.server';
import StatsPage from '../../src/routes/(app)/stats/+page.svelte';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import {
	createMatch,
	setGrade,
	softDeleteGrade,
	softDeleteMatch
} from '../../src/lib/server/db/matches';
import { loadStatsFacts } from '../../src/lib/server/db/stats-facts';
import { cardStats } from '../../src/lib/server/stats/cards';
import { colleagueStats } from '../../src/lib/server/stats/colleagues';
import { competitionStats } from '../../src/lib/server/stats/competitions';
import { selectMatches } from '../../src/lib/server/stats/filters';
import { gradeStats } from '../../src/lib/server/stats/grades';
import { scorelineStats } from '../../src/lib/server/stats/scorelines';
import { teamStats } from '../../src/lib/server/stats/teams';
import type { MatchFact, TournamentFact } from '../../src/lib/server/stats/types';
import { GRADE_SOURCES } from '../../src/lib/enums';
import {
	cardLinks,
	colleagueLinks,
	gradeLinks,
	scoreLinks,
	statLink,
	teamLinks,
	tournamentLink
} from '../../src/lib/stats-links';
import { parseStatsFilter, type Drill, type StatsFilter } from '../../src/lib/stats-query';
import { uuidv7 } from '../../src/lib/uuid';
import { testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { createTestDb, rawInsert, type TestDb } from '../helpers/test-db';

let t: TestDb;
let refs: Record<string, string>;
let ids: Record<'a' | 'b' | 'c' | 'd', string>;

beforeEach(() => {
	t = createTestDb();
	setAuthContext(createAuthContext({ db: t.db, config: testConfig() }));
	const s = t.sqlite;
	const season1 = rawInsert(s, 'season', { label: '2025-2026' });
	const season2 = rawInsert(s, 'season', { label: '2026-2027' });
	const league = rawInsert(s, 'competition', {
		name: 'Jongens O14 - Topklasse',
		scope: 'national',
		season_id: season1
	});
	const cup = rawInsert(s, 'competition', {
		name: 'Proef Cup',
		scope: 'international',
		season_id: season2
	});
	const alfa = rawInsert(s, 'team', { name: 'HC Alfa H1', club_name: 'HC Alfa' });
	const alfa2 = rawInsert(s, 'team', { name: 'HC Alfa H2', club_name: 'HC Alfa' });
	const beta = rawInsert(s, 'team', { name: 'HC Beta H1' });
	const anna = rawInsert(s, 'person', {
		display_name: 'Anna Proef',
		normalized_name: 'anna proef'
	});
	rawInsert(s, 'tournament_grade', { competition_id: cup, season_id: season2, score_10: 8.5 });
	refs = { season1, season2, league, cup, alfa, alfa2, beta, anna };
	const national = {
		seasonId: season1,
		scope: 'national' as const,
		status: 'played' as const,
		competitionId: league,
		partnerId: anna
	};
	ids = {
		a: createMatch(t.db, {
			...national,
			matchDate: '2025-09-06',
			discipline: 'outdoor',
			homeTeamId: alfa,
			awayTeamId: beta,
			homeScore: 4,
			awayScore: 6,
			cardsGreen: 2,
			cardsYellow: 1,
			cardsRed: 0
		}).id,
		b: createMatch(t.db, {
			...national,
			matchDate: '2025-10-04',
			homeTeamId: beta,
			awayTeamId: alfa2,
			homeScore: 6,
			awayScore: 4,
			cardsGreen: 0,
			cardsYellow: 0,
			cardsRed: 0
		}).id,
		c: createMatch(t.db, {
			...national,
			competitionId: null,
			partnerId: null,
			homeTeamId: alfa,
			awayTeamId: alfa2,
			cardsGreen: 1
		}).id,
		d: createMatch(t.db, {
			seasonId: season2,
			scope: 'international',
			status: 'played',
			matchDate: '2026-12-05',
			competitionId: cup,
			category: 'Men',
			homeCountry: 'Nederland',
			awayCountry: 'Belgie',
			cardsGreen: 0,
			cardsYellow: 0,
			cardsRed: 1
		}).id
	};
	setGrade(t.db, ids.a, { source: 'self', score10: 8 });
	setGrade(t.db, ids.a, { source: 'partner', score10: 6 });
	setGrade(t.db, ids.b, { source: 'self', score10: 9 });
});
afterEach(() => {
	setAuthContext(undefined);
	t.close();
});

const OWNER: App.Locals = {
	level: 'full',
	user: { id: uuidv7(), email: 'owner@example.test', totpEnabled: true },
	session: null
};

function call(load: unknown, path: string, locals: App.Locals = OWNER) {
	const { event } = fakeEvent({ path, locals });
	return (load as (event: never) => unknown)(event as never);
}

const listed = (query: string) =>
	(call(listLoad, `/matches?${query}`) as { matches: { id: string }[] }).matches
		.map((item) => item.id)
		.sort();
const sorted = (values: string[]) => [...values].sort();

describe('loadStatsFacts', () => {
	it('counts only live played matches and live grades', () => {
		const before = loadStatsFacts(t.db).matches;
		const scheduled = createMatch(t.db, {
			seasonId: refs.season1,
			scope: 'national',
			status: 'scheduled'
		}).id;
		const cancelled = createMatch(t.db, {
			seasonId: refs.season1,
			scope: 'national',
			status: 'cancelled'
		}).id;
		const loaded = loadStatsFacts(t.db).matches.map((match) => match.id);
		expect(loaded).not.toContain(scheduled);
		expect(loaded).not.toContain(cancelled);
		expect(loaded).toHaveLength(before.length);

		const grade = setGrade(t.db, ids.b, { source: 'coach', score10: 2 });
		softDeleteGrade(t.db, ids.b, grade.source);
		softDeleteMatch(t.db, ids.a);
		const facts = loadStatsFacts(t.db);
		expect(sorted(facts.matches.map((match) => match.id))).toEqual(sorted([ids.b, ids.c, ids.d]));
		expect(gradeStats(facts.matches, []).overall).toEqual({ value: 9, n: 1 });
		expect(teamStats(facts.matches).rows.find((row) => row.key === refs.alfa)?.count).toBe(1);
	});

	it('hides a tournament grade once its matches are deleted', () => {
		const stats = () => {
			const facts = loadStatsFacts(t.db);
			return gradeStats(facts.matches, facts.tournaments).tournaments;
		};
		expect(stats()).toHaveLength(1);
		softDeleteMatch(t.db, ids.d);
		expect(stats()).toEqual([]);
	});

	it('flags a shoot-out from the imported result while the row and the score stand', () => {
		const run = rawInsert(t.sqlite, 'import_run', {
			source: 'refassist_pdf',
			status: 'applied',
			started_at: '2026-12-01T10:00:00.000Z'
		});
		const row = rawInsert(t.sqlite, 'import_row', {
			run_id: run,
			row_no: 1,
			source_key: 'x',
			raw_json: JSON.stringify({ parsed: { match: { result: '4 - 6 (2 - 3)' } } }),
			status: 'created',
			match_id: ids.a
		});
		const flagged = () =>
			loadStatsFacts(t.db)
				.matches.filter((match) => match.shootout)
				.map((match) => match.id);
		expect(flagged()).toEqual([ids.a]);
		t.sqlite.prepare('UPDATE match SET home_score = 5 WHERE id = ?').run(ids.a);
		expect(flagged()).toEqual([]);
		t.sqlite.prepare('UPDATE match SET home_score = 4 WHERE id = ?').run(ids.a);
		t.sqlite.prepare("UPDATE import_row SET status = 'undone' WHERE id = ?").run(row);
		expect(flagged()).toEqual([]);
	});
});

interface Linked {
	name: string;
	query: string;
	/** The number shown, computed again over some matches. */
	value: (facts: MatchFact[]) => number;
	/** For a count of matches: the list must be exactly this long. */
	isCount: boolean;
}

/** Every linked number of the page for these facts, built with the page's own link builders. */
function linkedNumbers(filter: StatsFilter, facts: MatchFact[], tournaments: TournamentFact[]) {
	const links: Linked[] = [];
	const count = (name: string, query: string, value: Linked['value']) =>
		links.push({ name, query, value, isCount: true });
	const sum = (name: string, query: string, value: Linked['value']) =>
		links.push({ name, query, value, isCount: false });

	count('total', statLink(filter), (f) => f.length);
	for (const what of ['teams', 'score', 'cards', 'grade', 'comp', 'partner', 'shootout'] as const) {
		const covered = {
			teams: (f: MatchFact[]) => teamStats(f).coverage.covered,
			score: (f: MatchFact[]) => scorelineStats(f).coverage.covered,
			cards: (f: MatchFact[]) => cardStats(f).coverage.covered,
			grade: (f: MatchFact[]) => gradeStats(f, []).coverage.covered,
			comp: (f: MatchFact[]) => competitionStats(f).coverage.covered,
			partner: (f: MatchFact[]) => colleagueStats(f).coverage.covered,
			shootout: (f: MatchFact[]) => scorelineStats(f).shootouts
		}[what];
		count(`coverage ${what}`, statLink(filter, { has: what }), covered);
	}
	for (const byClub of [false, true]) {
		for (const row of teamStats(facts, byClub).rows) {
			const to = teamLinks(filter, row.key, byClub);
			const of = (f: MatchFact[]) => teamStats(f, byClub).rows.find((r) => r.key === row.key);
			count(`${row.name} count`, to.count, (f) => of(f)?.count ?? 0);
			count(`${row.name} home`, to.home, (f) => of(f)?.home ?? 0);
			count(`${row.name} away`, to.away, (f) => of(f)?.away ?? 0);
			count(`${row.name} average`, to.average, (f) => of(f)?.average.n ?? 0);
		}
	}
	const scores = scorelineStats(facts);
	for (const [kind, list] of [
		['score', 'played'],
		['norm', 'normalised']
	] as const) {
		for (const row of scores[list]) {
			const to = scoreLinks(filter, kind, row.score);
			const of = (f: MatchFact[]) => scorelineStats(f)[list].find((r) => r.score === row.score);
			count(`${kind} ${row.score}`, to.count, (f) => of(f)?.count ?? 0);
			count(`${kind} ${row.score} shootouts`, to.shootouts, (f) => of(f)?.shootouts ?? 0);
		}
	}
	const cardData = cardStats(facts);
	const cardGroups = [
		{ drill: {} as Drill, of: (f: MatchFact[]) => cardStats(f).overall, summary: cardData.overall },
		...cardData.bySeason.map((g) => ({
			drill: { dseason: g.key } as Drill,
			of: (f: MatchFact[]) => cardStats(f).bySeason.find((x) => x.key === g.key)?.summary,
			summary: g.summary
		})),
		...cardData.byClass.map((g) => ({
			drill: { dclass: g.key } as Drill,
			of: (f: MatchFact[]) => cardStats(f).byClass.find((x) => x.key === g.key)?.summary,
			summary: g.summary
		}))
	];
	for (const { drill, of, summary } of cardGroups) {
		const to = cardLinks(filter, drill, summary);
		const name = `cards ${JSON.stringify(drill)}`;
		count(`${name} known`, to.known, (f) => of(f)?.known ?? 0);
		count(`${name} average`, to.average, (f) => of(f)?.known ?? 0);
		count(`${name} none`, to.none, (f) => of(f)?.none ?? 0);
		for (const colour of ['green', 'yellow', 'red', 'total'] as const) {
			sum(`${name} ${colour}`, to[colour], (f) => of(f)?.[colour] ?? 0);
		}
		if (summary.max !== null) sum(`${name} max`, to.max, (f) => of(f)?.max ?? 0);
	}
	const gradeData = gradeStats(facts, []);
	const gradeGroups = [
		{ drill: {} as Drill, of: (f: MatchFact[]) => gradeStats(f, []) },
		...gradeData.bySeason.map((g) => ({
			drill: { dseason: g.key } as Drill,
			of: (f: MatchFact[]) => gradeStats(f, []).bySeason.find((x) => x.key === g.key)
		})),
		...gradeData.byClass.map((g) => ({
			drill: { dclass: g.key } as Drill,
			of: (f: MatchFact[]) => gradeStats(f, []).byClass.find((x) => x.key === g.key)
		})),
		...gradeData.byDiscipline.map((g) => ({
			drill: { ddiscipline: g.key } as Drill,
			of: (f: MatchFact[]) => gradeStats(f, []).byDiscipline.find((x) => x.key === g.key)
		}))
	];
	for (const { drill, of } of gradeGroups) {
		const to = gradeLinks(filter, drill);
		count(`grade ${JSON.stringify(drill)}`, to.overall, (f) => of(f)?.overall.n ?? 0);
		for (const source of GRADE_SOURCES) {
			count(
				`grade ${source} ${JSON.stringify(drill)}`,
				to.source(source),
				(f) => of(f)?.sources[source].n ?? 0
			);
		}
	}
	for (const row of gradeStats(facts, tournaments).tournaments) {
		count(
			`tournament ${row.competition}`,
			tournamentLink(filter, row.seasonId, row.competitionKey),
			(f) =>
				gradeStats(f, tournaments).tournaments.find((r) => r.seasonId === row.seasonId)?.matches ??
				0
		);
	}
	const competitions = competitionStats(facts);
	for (const [list, key] of [
		['competitions', 'comp'],
		['groups', 'dclass'],
		['levels', 'level']
	] as const) {
		for (const row of competitions[list]) {
			count(
				`${key} ${row.key}`,
				statLink(filter, { [key]: row.key }),
				(f) => competitionStats(f)[list].find((r) => r.key === row.key)?.count ?? 0
			);
		}
	}
	for (const row of colleagueStats(facts).rows) {
		const to = colleagueLinks(filter, row.key);
		const of = (f: MatchFact[]) => colleagueStats(f).rows.find((r) => r.key === row.key);
		count(`${row.name} count`, to.count, (f) => of(f)?.count ?? 0);
		count(`${row.name} average`, to.average, (f) => of(f)?.average.n ?? 0);
		count(`${row.name} given`, to.given, (f) => of(f)?.given.n ?? 0);
	}
	return links;
}

describe('drill-down', () => {
	it.each(['', 'scope=national', 'from=2025-10-01', 'class=O14&discipline=outdoor'])(
		'every linked number lists exactly its matches (filter "%s")',
		(filterQuery) => {
			const filter = parseStatsFilter(new URLSearchParams(filterQuery));
			const loaded = loadStatsFacts(t.db);
			const facts = selectMatches(loaded.matches, filter);
			const links = linkedNumbers(filter, facts, loaded.tournaments);
			expect(links.length).toBeGreaterThan(20);
			for (const link of links) {
				const found = listed(link.query);
				const behind = facts.filter((match) => found.includes(match.id));
				// Nothing outside the filtered matches, and the number is all there is in the list:
				// none of its matches is missing.
				expect(behind.length, link.name).toBe(found.length);
				expect(link.value(behind), link.name).toBe(link.value(facts));
				if (link.isCount) expect(found.length, link.name).toBe(link.value(facts));
			}
		}
	);

	it('lists the matches behind some numbers by id', () => {
		expect(listed(teamLinks({}, refs.alfa, false).count)).toEqual(sorted([ids.a, ids.c]));
		expect(listed(teamLinks({}, 'hc alfa', true).count)).toEqual(sorted([ids.a, ids.b, ids.c]));
		expect(listed(scoreLinks({}, 'score', '4-6').count)).toEqual([ids.a]);
		expect(listed(scoreLinks({}, 'norm', '6-4').count)).toEqual(sorted([ids.a, ids.b]));
		expect(listed(statLink({}, { cards: 'none' }))).toEqual([ids.b]);
		expect(listed(statLink({ season: refs.season2 }))).toEqual([ids.d]);
		expect(listed(tournamentLink({}, refs.season2, 'proef cup'))).toEqual([ids.d]);
	});

	it('keeps the sorting, ignores the list filters, and says it is a selection', () => {
		const data = call(listLoad, `/matches?stat=1&sort=date&dir=asc&partner=${refs.anna}`) as {
			matches: { id: string }[];
			statsQuery: string | null;
		};
		// `partner` is a drill key here; scope etc. come from the statistics filter.
		expect(data.matches.map((item) => item.id)).toEqual([ids.a, ids.b]);
		expect(data.statsQuery).toBe('');
		expect((call(listLoad, '/matches') as { statsQuery: string | null }).statsQuery).toBeNull();
	});
});

describe('the statistics page load', () => {
	it('computes all six over the filtered matches', () => {
		const data = call(statsLoad, `/stats?season=${refs.season1}&club=1`) as {
			total: number;
			club: boolean;
			teams: { rows: { name: string; count: number }[] };
			grades: { tournaments: unknown[] };
			options: { seasons: { label: string }[]; classes: string[] };
		};
		expect(data.total).toBe(3);
		expect(data.club).toBe(true);
		expect(data.teams.rows[0]).toMatchObject({ name: 'HC Alfa', count: 3 });
		expect(data.grades.tournaments).toEqual([]);
		expect(data.options.seasons.map((option) => option.label)).toEqual(['2026-2027', '2025-2026']);
		expect(data.options.classes).toEqual(['O14', 'Heren', 'unknown']);
	});

	it('redirects without the owner', () => {
		let thrown: unknown;
		try {
			call(statsLoad, '/stats', { level: 'anonymous', user: null, session: null });
		} catch (error) {
			thrown = error;
		}
		expect(isRedirect(thrown)).toBe(true);
	});
});

/** The statistics page as the server sends it (without JavaScript: every table row is there). */
function renderStats(query: string) {
	const path = `/stats?${query}`;
	const data = call(statsLoad, path);
	const url = new URL(path, 'http://localhost');
	const { body } = render(StatsPage, {
		props: { data } as never,
		context: new Map([['__request__', { page: { url } }]])
	});
	return body.replace(/<!--.*?-->/g, '');
}

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

const section = (html: string, id: string) =>
	new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';

/** Every link to the match list, with what it shows. */
function listLinks(html: string) {
	return [...html.matchAll(/<a\b[^>]*?href="[^"]*?matches\?([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(
		([, query, content]) => ({ query: query.replaceAll('&amp;', '&'), text: textOf(content) })
	);
}

describe('the rendered statistics page', () => {
	it.each(['', 'club=1', 'scope=national', 'from=2025-10-01'])(
		'shows at every link the number its match list holds (query "%s")',
		(query) => {
			const facts = loadStatsFacts(t.db).matches;
			const links = listLinks(renderStats(query));
			expect(links.length).toBeGreaterThan(20);
			for (const link of links) {
				const found = listed(link.query);
				const behind = facts.filter((match) => found.includes(match.id));
				const drill = new URLSearchParams(link.query);
				const colour = drill.get('cards');
				const mean = /\(n=(\d+)\)$/.exec(link.text);
				if (colour === 'green' || colour === 'yellow' || colour === 'red' || colour === 'any') {
					const sum = behind.reduce(
						(total, match) =>
							total +
							(colour === 'any'
								? match.cards.green! + match.cards.yellow! + match.cards.red!
								: match.cards[colour]!),
						0
					);
					expect(String(sum), link.query).toBe(link.text);
				} else if (drill.has('maxcards')) {
					expect(drill.get('maxcards'), link.query).toBe(link.text);
					expect(found.length, link.query).toBeGreaterThan(0);
				} else if (mean) {
					expect(found.length, link.query).toBe(Number(mean[1]));
				} else if (/^\d+$/.test(link.text)) {
					expect(found.length, link.query).toBe(Number(link.text));
				} else {
					// An average or a tournament grade: there are matches behind it.
					expect(link.text, link.query).toMatch(/^\d+,\d+$/);
					expect(found.length, link.query).toBeGreaterThan(0);
				}
			}
		}
	);

	it('says what each statistic is based on only when it could not use every match', () => {
		const all = renderStats('');
		// only a and b have a score; c's yellow count is unknown
		expect(textOf(section(all, 'scorelines'))).toContain('Gebaseerd op 2 van 4 wedstrijden.');
		expect(textOf(section(all, 'cards'))).toContain('Gebaseerd op 3 van 4 wedstrijden.');
		expect(textOf(section(all, 'grades'))).toContain('Gebaseerd op 2 van 4 wedstrijden.');
		expect(textOf(section(all, 'teams'))).not.toContain('Gebaseerd op');
	});

	it('shows Dutch averages with n, the tournament grade apart and a table next to each chart', () => {
		const html = renderStats('');
		const grades = textOf(section(html, 'grades'));
		// a: (8 + 6) / 2 = 7; b: 9; mean 8,0 over 2
		expect(grades).toContain('Gemiddeld over alle wedstrijden: 8,0 (n=2)');
		expect(grades).toContain('Toernooicijfers');
		expect(grades.split('Proef Cup')).toHaveLength(2);
		expect(grades).toContain('8,50');
		for (const id of ['teams', 'scorelines', 'cards', 'grades', 'competitions', 'colleagues']) {
			expect(section(html, id), id).toContain('<table');
		}
		// The security policy refuses inline styles.
		expect(html).not.toMatch(/\sstyle="/);
	});

	it('says so when the filters select no match', () => {
		const html = renderStats('from=2030-01-01');
		expect(textOf(html)).toContain('Geen gefloten wedstrijden met deze filters.');
		expect(html).not.toContain('<section');
	});
});
