// Card totals and partners of a tournament, computed by hand, and the decision fields of a preview.

import { describe, expect, it } from 'vitest';
import { decisionsFrom, decisionsToSearch } from '../../src/lib/server/import/decisions';
import { totals } from '../../src/lib/server/tournaments/summary';
import { parseMatchForm } from '../../src/lib/match-form';
import { internalQuery, toPublic } from '../../src/lib/urls';

const match = (
	partner: string | null,
	cardsGreen: number | null,
	cardsYellow: number | null = cardsGreen === null ? null : 0,
	cardsRed: number | null = cardsGreen === null ? null : 0
) => ({ partner, cardsGreen, cardsYellow, cardsRed });

describe('tournament totals', () => {
	it('sums only matches with all three colours known, and counts partners', () => {
		const result = totals([
			match('Bea', 2, 1, 0),
			match('Arno', 1),
			match('Bea', null),
			match(null, 3, null, 0)
		]);
		expect(result.cards).toEqual({ green: 3, yellow: 1, red: 0, known: 2, total: 4 });
		expect(result.partners).toEqual([
			{ name: 'Bea', count: 2 },
			{ name: 'Arno', count: 1 }
		]);
	});
});

describe('tournament decisions', () => {
	it('survive the preview address with their Dutch names, "none" included', () => {
		const decisions = decisionsFrom([
			['event.0123456789ab', 'none'],
			['event.ba9876543210', 'new'],
			['ename.aaaaaaaaaaaa', 'NK Proef'],
			['event.cccccccccccc', 'nonsense']
		]);
		const address = toPublic(`/import/abc?${decisionsToSearch(decisions)}`);
		expect(address).toContain('toernooidag.0123456789ab=geen');
		expect(address).toContain('toernooidag.ba9876543210=nieuw');
		expect(address).toContain('toernooinaam.aaaaaaaaaaaa=NK+Proef');
		const back = decisionsFrom(internalQuery(new URL(address, 'https://x').searchParams));
		expect(back.events).toEqual({ '0123456789ab': 'none', ba9876543210: 'new' });
		expect(back.eventNames).toEqual({ aaaaaaaaaaaa: 'NK Proef' });
	});

	it('leave the tournament link alone when the form does not post it', () => {
		const form = new FormData();
		for (const [key, value] of [
			['scope', 'national'],
			['status', 'played'],
			['date', '2026-09-12'],
			['then', 'list']
		]) {
			form.set(key, value);
		}
		const absent = parseMatchForm(form, { dateRequired: true });
		expect(absent.ok && absent.data.tournamentLink).toBeUndefined();
		form.set('tournamentLink', '');
		const cleared = parseMatchForm(form, { dateRequired: true });
		expect(cleared.ok && cleared.data.tournamentLink).toBeNull();
	});
});
