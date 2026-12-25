// The tournament suggester on hand-written facts. All names are fictional.

import { describe, expect, it } from 'vitest';
import {
	suggestTournaments,
	type ExistingTournament,
	type Fact
} from '../../src/lib/server/tournaments/suggest';

let n = 0;
function fact(over: Partial<Fact> = {}): Fact {
	n += 1;
	return {
		matchId: `match-${n}`,
		seasonId: 'season',
		seasonLabel: '2026-2027',
		date: '2026-09-12',
		venueId: 'venue',
		venueName: 'Proefpark',
		discipline: 'outdoor',
		scope: 'national',
		card: null,
		classText: 'Heren - 2e klasse',
		officials: [],
		international: null,
		...over
	};
}
const strongOf = (facts: Fact[]) =>
	suggestTournaments(facts, []).flatMap((p) => p.matches.map((m) => [p.name, m.strong]));

describe('strong signals', () => {
	it.each(['Jongens O14 - Poulefase', 'Jongens O14 - Halve Finales', 'NK Jongens O14 - Dag 1'])(
		'reads the class %s',
		(classText) => {
			const [proposal] = suggestTournaments([fact({ classText })], []);
			expect(proposal.matches[0]).toMatchObject({ strong: true, signals: ['class'] });
			expect(proposal.name).toBe(classText.split(' - ')[0]);
		}
	);

	it.each(['Bondsgedelegeerde', 'Bondgedelegeerde', 'Locatieleiding'])('reads a %s', (role) => {
		expect(strongOf([fact({ officials: [role] })])).toEqual([['Toernooi Proefpark', true]]);
	});

	it('takes the name of a tournament card', () => {
		const card = { title: 'NK Proef', from: '2026-09-12', to: '2026-09-13' };
		const proposals = suggestTournaments([fact({ card }), fact({ card, date: '2026-09-13' })], []);
		expect(proposals).toHaveLength(1);
		expect(proposals[0].name).toBe('NK Proef');
		expect(proposals[0].matches).toHaveLength(2);
	});
});

describe('weak and no signals', () => {
	it('proposes nothing for a single league match or a cup round', () => {
		expect(suggestTournaments([fact()], [])).toEqual([]);
		expect(suggestTournaments([fact({ classText: 'Silver Cup Ronde 4' })], [])).toEqual([]);
		expect(suggestTournaments([fact({ classText: 'Gold Cup - Finale' })], [])).toEqual([]);
	});

	it('offers, without selecting, two matches on one date and venue', () => {
		const [proposal] = suggestTournaments([fact(), fact()], []);
		expect(proposal.matches.map((m) => [m.strong, m.signals])).toEqual([
			[false, ['same_day']],
			[false, ['same_day']]
		]);
		expect(suggestTournaments([fact(), fact({ date: '2026-09-13' })], [])).toEqual([]);
	});
});

describe('grouping and reuse', () => {
	const poule = (date: string) => fact({ classText: 'NK O16 - Poulefase', date });

	it('keeps one name together within seven days and apart after that', () => {
		const proposals = suggestTournaments(
			[poule('2026-09-12'), poule('2026-09-19'), poule('2026-10-10')],
			[]
		);
		expect(proposals.map((p) => p.matches.length)).toEqual([2, 1]);
		expect(proposals[0].ref).not.toBe(proposals[1].ref);
	});

	const existing = (over: Partial<ExistingTournament>): ExistingTournament => ({
		id: 'existing',
		name: 'NK O16',
		seasonId: 'season',
		discipline: 'outdoor',
		competitionId: null,
		venueId: null,
		dates: ['2026-09-13'],
		...over
	});

	it('reuses a tournament by name near in time, or by a day at the same venue', () => {
		const reuse = (over: Partial<ExistingTournament>) =>
			suggestTournaments([poule('2026-09-12')], [existing(over)])[0].existingId;
		expect(reuse({})).toBe('existing');
		expect(reuse({ name: 'Anders', venueId: 'venue', dates: ['2026-09-12'] })).toBe('existing');
		expect(reuse({ dates: ['2026-10-30'] })).toBeNull();
		expect(reuse({ seasonId: 'other' })).toBeNull();
		expect(reuse({ discipline: 'indoor' })).toBeNull();
	});

	it('groups and reuses an international competition without dates', () => {
		const international = { competitionId: 'comp', name: 'Proef Cup' };
		const [proposal] = suggestTournaments(
			[fact({ international, date: null }), fact({ international, date: null })],
			[existing({ competitionId: 'comp', dates: [] })]
		);
		expect(proposal).toMatchObject({ existingId: 'existing', scope: 'international' });
		expect(proposal.matches).toHaveLength(2);
	});
});
