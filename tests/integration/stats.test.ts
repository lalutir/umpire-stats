// The statistics against a real database: what the loader counts, the shoot-out flag from an
// imported row, and that every linked number opens a match list with exactly the matches behind it.
// All names are fictional.

import { ANCHOR, internalQuery } from '../../src/lib/urls';
import { isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load as listLoad } from '../../src/routes/(app)/matches/+page.server';
import { load as statsLoad } from '../../src/routes/(app)/stats/+page.server';
import { load as colleagueLoad } from '../../src/routes/(app)/stats/colleagues/[id]/+page.server';
import ColleaguePage from '../../src/routes/(app)/stats/colleagues/[id]/+page.svelte';
import { load as viewLoad } from '../../src/routes/(app)/stats/[view]/+page.server';
import ViewPage from '../../src/routes/(app)/stats/[view]/+page.svelte';
import StatsPage from '../../src/routes/(app)/stats/+page.svelte';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import {
	createMatch,
	setGrade,
	setNote,
	softDeleteNote,
	softDeleteGrade,
	softDeleteMatch,
	updateMatch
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
import { bestsStats } from '../../src/lib/server/stats/bests';
import { calibrationStats } from '../../src/lib/server/stats/calibration';
import { coachStats } from '../../src/lib/server/stats/coaches';
import { colleagueDetail } from '../../src/lib/server/stats/colleague-detail';
import { completenessStats } from '../../src/lib/server/stats/completeness';
import { feedbackStats } from '../../src/lib/server/stats/feedback';
import { internationalStats } from '../../src/lib/server/stats/international';
import { itemStats } from '../../src/lib/server/stats/items';
import { matchCharacterStats } from '../../src/lib/server/stats/match-character';
import { progressionStats } from '../../src/lib/server/stats/progression';
import { rematchStats } from '../../src/lib/server/stats/rematches';
import { rhythmStats } from '../../src/lib/server/stats/rhythm';
import { roundStats } from '../../src/lib/server/stats/rounds';
import { teamFeedbackStats } from '../../src/lib/server/stats/team-feedback';
import { trendStats } from '../../src/lib/server/stats/trend';
import { venueStats } from '../../src/lib/server/stats/venues';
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
	const links = html.matchAll(
		/<a\b[^>]*?href="([^"]*?)wedstrijden\?([^"]*)"[^>]*>([\s\S]*?)<\/a>/g
	);
	// '/statistieken/wedstrijden?...' is a statistics page, not the match list.
	return [...links]
		.filter(([, before]) => !before.endsWith('statistieken/'))
		.map(([, , query, content]) => ({
			query: internalQuery(new URLSearchParams(query.replaceAll('&amp;', '&'))).toString(),
			text: textOf(content)
		}));
}

/** Every link shows the number of matches, or the sum or average, of exactly its own list. */
function expectLinksToHold(links: ReturnType<typeof listLinks>) {
	const facts = loadStatsFacts(t.db).matches;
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

describe('the rendered statistics page', () => {
	it.each(['', 'club=1', 'scope=national', 'from=2025-10-01'])(
		'shows at every link the number its match list holds (query "%s")',
		(query) => {
			const links = listLinks(renderStats(query));
			expect(links.length).toBeGreaterThan(20);
			expectLinksToHold(links);
		}
	);

	it('says what each statistic is based on only when it could not use every match', () => {
		const all = renderStats('');
		// only a and b have a score; c's yellow count is unknown
		expect(textOf(section(all, ANCHOR.scorelines))).toContain('Gebaseerd op 2 van 4 wedstrijden.');
		expect(textOf(section(all, ANCHOR.cards))).toContain('Gebaseerd op 3 van 4 wedstrijden.');
		expect(textOf(section(all, ANCHOR.grades))).toContain('Gebaseerd op 2 van 4 wedstrijden.');
		expect(textOf(section(all, ANCHOR.teams))).not.toContain('Gebaseerd op');
	});

	it('shows Dutch averages with n, the tournament grade apart and a table next to each chart', () => {
		const html = renderStats('');
		const grades = textOf(section(html, ANCHOR.grades));
		// a: (8 + 6) / 2 = 7; b: 9; mean 8,0 over 2
		expect(grades).toContain('Gemiddeld over alle wedstrijden: 8,0 (n=2)');
		expect(grades).toContain('Toernooicijfers');
		expect(grades.split('Proef Cup')).toHaveLength(2);
		expect(grades).toContain('8,50');
		for (const id of [
			ANCHOR.teams,
			ANCHOR.scorelines,
			ANCHOR.cards,
			ANCHOR.grades,
			ANCHOR.competitions,
			ANCHOR.colleagues
		]) {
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

const VIEWS = [
	'development',
	'feedback',
	'matches',
	'people',
	'international',
	'completeness'
] as const;

/** Gives the seeded matches what statistics 7 to 21 read: places, times, items, notes, coaches. */
function enrich() {
	const venueId = rawInsert(t.sqlite, 'venue', { name: 'Proefpark' });
	updateMatch(t.db, ids.a, {
		venueId,
		hallOrPitch: 'Veld 1',
		kickoffAt: '2025-09-06T12:00:00.000Z'
	});
	updateMatch(t.db, ids.b, { venueId });
	setGrade(t.db, ids.a, {
		source: 'self',
		score10: 8,
		formVersion: 'v2_1to5',
		itemScores: { wedstrijdmanagement: 4, persoonlijkheid: 4, samenwerken: 4 }
	});
	setGrade(t.db, ids.a, {
		source: 'coach',
		score10: 6.67,
		formVersion: 'v1_1to3',
		itemScores: [2, 2, 2, 2, 2],
		authorName: 'Carla Proef'
	});
	setNote(t.db, ids.a, {
		source: 'coach',
		body: '<b>Goede positie</b>',
		authorName: 'Carla Proef'
	});
	setGrade(t.db, ids.b, {
		source: 'home_team',
		score10: 8,
		formVersion: 'v2_1to5',
		itemScores: [4, 4, 4]
	});
	setNote(t.db, ids.b, { source: 'home_team', body: 'Rustig gefloten' });
	// The same two teams again, on the same day as a, and a third match for HC Alfa H1.
	const again = createMatch(t.db, {
		seasonId: refs.season1,
		scope: 'national',
		status: 'played',
		matchDate: '2025-09-06',
		homeTeamId: refs.beta,
		awayTeamId: refs.alfa,
		partnerId: refs.anna
	}).id;
	// Graded but undated, as an Excel import leaves it: no part of the trend or its season average.
	const undated = createMatch(t.db, {
		seasonId: refs.season1,
		scope: 'national',
		status: 'played',
		partnerId: refs.anna
	}).id;
	setGrade(t.db, undated, { source: 'self', score10: 5 });
	return { again };
}

function renderView(view: string, query = '') {
	const path = `/stats/${view}?${query}`;
	const { event } = fakeEvent({ path, locals: OWNER });
	Object.assign(event, { params: { view } });
	const data = (viewLoad as (event: never) => unknown)(event as never);
	const { body } = render(ViewPage, {
		props: { data } as never,
		context: new Map([['__request__', { page: { url: new URL(path, 'http://localhost') } }]])
	});
	return body.replace(/<!--.*?-->/g, '');
}

function renderColleague(id: string, query = '', locals: App.Locals = OWNER) {
	const path = `/stats/colleagues/${id}?${query}`;
	const { event } = fakeEvent({ path, locals });
	Object.assign(event, { params: { id } });
	const data = (colleagueLoad as (event: never) => unknown)(event as never);
	const { body } = render(ColleaguePage, {
		props: { data } as never,
		context: new Map([['__request__', { page: { url: new URL(path, 'http://localhost') } }]])
	});
	return body.replace(/<!--.*?-->/g, '');
}

function thrownBy(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	throw new Error('expected a throw');
}

describe('statistics 7 to 21', () => {
	it.each(['', 'scope=national', 'from=2025-10-01', 'class=O14&discipline=outdoor'])(
		'every linked number on every page lists exactly its matches (query "%s")',
		(query) => {
			enrich();
			const links = [
				...VIEWS.flatMap((view) => listLinks(renderView(view, query))),
				...listLinks(renderColleague(refs.anna, query))
			];
			expect(links.length).toBeGreaterThan(40);
			expectLinksToHold(links);
		}
	);

	it('lists the matches behind the new keys by id', () => {
		const { again } = enrich();
		const list = (drill: Drill) => listed(statLink({}, drill));
		expect(list({ item: 'wedstrijdmanagement', source: 'self' })).toEqual([ids.a]);
		expect(list({ pair: 'coach' })).toEqual([ids.a]);
		expect(list({ result: 'won' })).toEqual([ids.b]);
		expect(list({ coach: 'carla proef' })).toEqual([ids.a]);
		expect(list({ nq: 'positie' })).toEqual([ids.a]);
		expect(list({ days: 'multi' })).toEqual(sorted([ids.a, again]));
		expect(list({ hour: 14 })).toEqual([ids.a]);
		expect(list({ venue: 'proefpark', hall: 'veld 1' })).toEqual([ids.a]);
		expect(list({ vs1: refs.alfa, vs2: refs.beta })).toEqual(sorted([ids.a, again]));
		expect(list({ cat: 'men' })).toEqual([ids.d]);
		expect(list({ dscope: 'national', missing: 'self' })).toEqual(sorted([ids.c, again]));
		expect(list({ missing: 'colleague' })).toEqual(sorted([ids.c, ids.d]));
	});

	it('leaves deleted matches and grades and matches that were not played out', () => {
		enrich();
		const all = () => {
			const { matches, tournaments } = loadStatsFacts(t.db);
			return JSON.stringify([
				itemStats(matches),
				trendStats(matches),
				calibrationStats(matches),
				progressionStats(matches),
				bestsStats(matches),
				feedbackStats(matches),
				teamFeedbackStats(matches),
				matchCharacterStats(matches),
				venueStats(matches),
				rhythmStats(matches),
				rematchStats(matches),
				coachStats(matches),
				colleagueDetail(matches, refs.anna),
				completenessStats(matches),
				internationalStats(matches, tournaments)
			]);
		};
		const before = all();
		const extra = {
			seasonId: refs.season1,
			scope: 'national' as const,
			matchDate: '2025-09-06',
			homeTeamId: refs.alfa,
			awayTeamId: refs.beta,
			homeScore: 9,
			awayScore: 0,
			partnerId: refs.anna,
			cardsGreen: 5,
			cardsYellow: 5,
			cardsRed: 5
		};
		const deleted = createMatch(t.db, { ...extra, status: 'played' }).id;
		setGrade(t.db, deleted, { source: 'coach', score10: 1, authorName: 'Weg' });
		setNote(t.db, deleted, { source: 'coach', body: 'weg' });
		softDeleteMatch(t.db, deleted);
		for (const status of ['scheduled', 'cancelled'] as const) {
			const id = createMatch(t.db, { ...extra, status }).id;
			setGrade(t.db, id, { source: 'self', score10: 1 });
			setNote(t.db, id, { source: 'self', body: 'niet gespeeld' });
		}
		setGrade(t.db, ids.b, { source: 'partner', score10: 1 });
		softDeleteGrade(t.db, ids.b, 'partner');
		setNote(t.db, ids.b, { source: 'partner', body: 'ingetrokken' });
		softDeleteNote(t.db, ids.b, 'partner');
		expect(all()).toBe(before);
	});

	it('loads the place, the time and what the forms said', () => {
		enrich();
		const found = loadStatsFacts(t.db).matches.find((match) => match.id === ids.a)!;
		expect(found).toMatchObject({
			kickoffAt: '2025-09-06T12:00:00.000Z',
			venue: { key: 'proefpark', name: 'Proefpark' },
			hall: 'Veld 1'
		});
		expect(found.grades.find((grade) => grade.source === 'coach')).toMatchObject({
			formVersion: 'v1_1to3',
			itemScores: [2, 2, 2, 2, 2],
			author: 'Carla Proef'
		});
		expect(found.notes).toEqual([
			{ source: 'coach', body: '<b>Goede positie</b>', author: 'Carla Proef' }
		]);
	});

	it('draws every chart next to a table, without inline styles', () => {
		enrich();
		for (const view of VIEWS) {
			const html = renderView(view);
			expect(html, view).not.toMatch(/\sstyle="/);
			for (const [part] of html.matchAll(/<section [\s\S]*?<\/section>/g)) {
				if (part.includes('<svg')) expect(part, view).toContain('<table');
			}
		}
		const development = renderView('development');
		expect(textOf(section(development, ANCHOR.items))).toContain('Positionering');
		expect(textOf(section(development, ANCHOR.trend))).toContain(
			'Gebaseerd op 2 van 6 wedstrijden.'
		);
	});

	it('keeps every link inside the season, discipline, scope and end date filters', () => {
		enrich();
		for (const query of [
			`season=${refs.season1}`,
			'discipline=outdoor',
			'scope=international',
			'to=2025-09-30'
		]) {
			const inside = selectMatches(
				loadStatsFacts(t.db).matches,
				parseStatsFilter(new URLSearchParams(query))
			).map((match) => match.id);
			const links = [
				...VIEWS.flatMap((view) => listLinks(renderView(view, query))),
				...listLinks(renderColleague(refs.anna, query))
			];
			expect(links.length, query).toBeGreaterThan(0);
			expectLinksToHold(links);
			for (const link of links) {
				expect(
					listed(link.query).filter((id) => !inside.includes(id)),
					link.query
				).toEqual([]);
			}
		}
		// Renders every view four times; too slow for the default limit when all files run at once.
	}, 30_000);

	it('draws the radar and the trend, and marks the form change only when both scales occur', () => {
		const { again } = enrich();
		const before = renderView('development');
		for (const id of [ANCHOR.items, ANCHOR.trend]) {
			expect(section(before, id), id).toContain('<svg');
			expect(section(before, id), id).toContain('<table');
		}
		expect(section(before, ANCHOR.trend)).not.toContain('class="marker');
		setGrade(t.db, again, { source: 'coach', score10: 8, formVersion: 'v2_1to5' });
		expect(section(renderView('development'), ANCHOR.trend)).toContain('class="marker');
	});

	it('searches the feedback, keeps the search in the form and escapes the comments', () => {
		enrich();
		const all = renderView('feedback');
		expect(all).toContain('&lt;b>Goede positie');
		expect(all).not.toContain('<b>Goede');
		expect(textOf(all)).toContain('Rustig gefloten');
		const found = renderView('feedback', 'q=positie&source=coach');
		expect(textOf(found)).not.toContain('Rustig gefloten');
		expect(found).toContain('value="positie"');
		expect(found).toMatch(/<input type="hidden" name="zoek" value="positie"/);
		expect(textOf(renderView('feedback', 'source=self'))).toContain('Geen opmerkingen gevonden.');
	});

	it('applies the filters and says when they select nothing', () => {
		enrich();
		for (const view of VIEWS) {
			const html = renderView(view, 'from=2030-01-01');
			expect(textOf(html), view).toContain('Geen gefloten wedstrijden met deze filters.');
			expect(html, view).not.toContain('<section');
		}
		expect(textOf(renderColleague(refs.anna, 'from=2030-01-01'))).toContain(
			'Geen wedstrijden samen met deze filters.'
		);
	});

	it('answers 404 for an unknown page or colleague and redirects without the owner', () => {
		expect(thrownBy(() => renderView('nonsense'))).toMatchObject({ status: 404 });
		expect(thrownBy(() => renderColleague('nobody'))).toMatchObject({ status: 404 });
		expect(thrownBy(() => renderColleague(uuidv7()))).toMatchObject({ status: 404 });
		const anonymous: App.Locals = { level: 'anonymous', user: null, session: null };
		expect(isRedirect(thrownBy(() => renderColleague(refs.anna, '', anonymous)))).toBe(true);
		expect(isRedirect(thrownBy(() => call(viewLoad, '/stats/matches', anonymous)))).toBe(true);
	});
});

describe('statistic 22 on the database', () => {
	it('counts live played matches only, and each number lists exactly its matches', () => {
		const add = (round: string | null, more: Record<string, unknown> = {}) =>
			createMatch(t.db, {
				seasonId: refs.season1,
				scope: 'national',
				status: 'played',
				matchDate: '2025-11-01',
				competitionId: refs.league,
				round,
				...more
			}).id;
		const first = add('Ronde 4');
		const second = add('ronde  4');
		add('Ronde 4', { status: 'scheduled' });
		softDeleteMatch(t.db, add('Ronde 4'));

		const facts = loadStatsFacts(t.db).matches;
		const { rounds, coverage } = roundStats(facts);
		expect(rounds.map((row) => [row.season, row.round, row.count])).toEqual([
			['2025-2026', 'Ronde 4', 2]
		]);
		// a, b, c and d of the fixture have no round.
		expect(coverage).toEqual({ covered: 2, total: 6 });
		const [row] = rounds;
		const link = statLink(parseStatsFilter(new URLSearchParams()), {
			dseason: row.seasonId,
			comp: row.competitionKey,
			round: row.roundKey
		});
		expect(listed(link.slice(link.indexOf('?') + 1))).toEqual(sorted([first, second]));
	});
});
