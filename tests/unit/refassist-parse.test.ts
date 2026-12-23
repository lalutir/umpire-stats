import { describe, expect, it } from 'vitest';
import { parseRefassist, RefassistUploadError } from '../../src/lib/server/import/refassist/parse';
import type { Card, MatchCard } from '../../src/lib/server/import/refassist/types';
import {
	matchCardHtml,
	refassistPage,
	SECRET,
	tournamentCardHtml,
	type MatchSpec
} from '../helpers/refassist-page';

const parse = (...cards: string[]): Card[] => parseRefassist(refassistPage(...cards));
const one = (spec: MatchSpec = {}) => parse(matchCardHtml(spec))[0] as MatchCard;

describe('parseRefassist', () => {
	it('reads every field of a match card', () => {
		expect(one()).toEqual({
			kind: 'match',
			matchId: '1001',
			home: 'Testclub H1',
			away: 'Proefclub H1',
			date: '2026-09-13',
			time: '14:30',
			kickoffAt: '2026-09-13T12:30:00.000Z',
			season: '2026-2027',
			role: 'umpire',
			roleText: 'Scheidsrechter',
			discipline: 'outdoor',
			venue: 'Sportpark Voorbeeld',
			address: ['Laan 1', '1234 AB Teststad'],
			poules: 'Heren - 2e klasse - C',
			competitionText: 'Heren - 2e klasse',
			tournament: null,
			colleagues: ['x. Voorbeeld', 'y. Figurant'],
			flags: []
		});
	});

	it('reads winter time, the season boundary, the reserve role and indoor', () => {
		const card = one({
			date: 'za 1 aug 2026',
			role: 'Reserve scheidsrechter · Zaal'
		});
		expect(card).toMatchObject({ season: '2026-2027', role: 'reserve', discipline: 'indoor' });
		expect(one({ date: 'vr 31 jul 2026' }).season).toBe('2025-2026');
		expect(one({ date: 'zo 13 dec 2026', time: '18:30' }).kickoffAt).toBe(
			'2026-12-13T17:30:00.000Z'
		);
		expect(one({ role: 'Scheidsrechter 2 · Veld' }).role).toBe('umpire');
	});

	it('flags what it does not recognise instead of guessing', () => {
		const card = one({ role: 'Videoscheidsrechter', extra: '<span>Onder voorbehoud</span>' });
		expect(card.role).toBeNull();
		expect(card.discipline).toBeNull();
		expect(card.flags).toEqual(['unknown_role', 'discipline_unknown', 'unknown_marker']);
	});

	it.each([
		['no_id', { id: null }],
		['no_teams', { away: '' }],
		['no_date', { date: 'binnenkort' }],
		['no_date', { date: '31 feb 2026' }]
	])('fails a card with %s', (code, spec) => {
		expect(parse(matchCardHtml(spec))[0]).toMatchObject({ kind: 'failed', code });
	});

	it('fails the second card with the same match id', () => {
		const cards = parse(matchCardHtml(), matchCardHtml());
		expect(cards[1]).toMatchObject({ kind: 'failed', code: 'duplicate_card' });
	});

	it('reads a tournament card and names the matches on its dates, not a season-long card', () => {
		const cards = parse(
			tournamentCardHtml({
				title: 'Oefenwedstrijden (los) nationale teams',
				range: 'za 1 aug 2026 - zo 1 aug 2027'
			}),
			tournamentCardHtml({ title: 'NK O14 Poulefase', range: 'za 20 - zo 21 jun 2026' }),
			matchCardHtml({ date: 'za 20 jun 2026', poules: 'Meisjes O14 - Poulefase - A' }),
			matchCardHtml({ id: '1002', date: 'za 27 jun 2026' })
		);
		expect(cards[1]).toEqual({
			kind: 'tournament',
			title: 'NK O14 Poulefase',
			from: '2026-06-20',
			to: '2026-06-21',
			location: 'Sportpark Voorbeeld'
		});
		expect((cards[2] as MatchCard).tournament).toBe('NK O14 Poulefase');
		expect((cards[3] as MatchCard).tournament).toBeNull();
	});

	it('returns nothing of the token, the account ids or the rest of the page', () => {
		const output = JSON.stringify(parse(matchCardHtml()));
		expect(output).not.toContain(SECRET);
		expect(output).not.toContain('Mijn account');
		expect(output).not.toContain('Details');
	});

	it('refuses a page without cards', () => {
		expect(() => parseRefassist('<html><body><p>Inloggen</p></body></html>')).toThrow(
			RefassistUploadError
		);
	});
});
