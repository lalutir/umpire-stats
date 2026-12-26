import { describe, expect, it } from 'vitest';
import {
	planLinks,
	type LinkableMatch,
	type LinkableRow
} from '../../src/lib/server/import/excel/link';

const SEASON = 'season-1';
const ANNA = 'person-anna';
const BRAM = 'person-bram';

function row(ref: string, partnerId: string | null, grades: LinkableRow['grades']): LinkableRow {
	const partnerIds = partnerId ? [partnerId] : [];
	return { ref, seasonId: SEASON, scope: 'national', partnerIds, grades };
}

function match(
	id: string,
	partnerId: string | null,
	grades: LinkableMatch['grades'],
	extra: Partial<LinkableMatch> = {}
): LinkableMatch {
	return { id, seasonId: SEASON, scope: 'national', partnerId, claimed: false, grades, ...extra };
}

const g = (source: 'self' | 'partner' | 'coach' | 'home_team' | 'away_team', score10: number) => ({
	source,
	score10
});

describe('link planning', () => {
	it('links a row to the one match with the same partner and agreeing grades', () => {
		const plans = planLinks(
			[row('r1', ANNA, [g('self', 7.5), g('partner', 8)])],
			[
				match('m1', ANNA, [g('self', 7.5), g('partner', 8), g('coach', 9)]),
				match('m2', BRAM, [g('self', 7.5)])
			]
		);
		const plan = plans.get('r1')!;
		expect(plan.default).toBe('m1');
		expect(plan.reason).toBeNull();
		expect(plan.candidates.map((c) => [c.matchId, c.tier])).toEqual([['m1', 'strict']]);
		expect(plan.candidates[0].shared).toEqual([
			{ source: 'self', sheet: 7.5, existing: 7.5, equal: true },
			{ source: 'partner', sheet: 8, existing: 8, equal: true }
		]);
	});

	it('accepts grades that agree to within 0.05 (a sheet rounds)', () => {
		const plans = planLinks(
			[row('r1', ANNA, [g('self', 7.5)])],
			[match('m1', ANNA, [g('self', 7.54)])]
		);
		expect(plans.get('r1')!.default).toBe('m1');
		const apart = planLinks(
			[row('r1', ANNA, [g('self', 7.5)])],
			[match('m1', ANNA, [g('self', 7.6)])]
		);
		expect(apart.get('r1')!.default).toBeNull();
	});

	it('does not link on another partner, season, scope or an unknown partner', () => {
		const rows = [row('r1', ANNA, [g('self', 8)])];
		for (const other of [
			match('m1', BRAM, [g('self', 8)]),
			match('m1', null, [g('self', 8)]),
			match('m1', ANNA, [g('self', 8)], { seasonId: 'season-2' }),
			match('m1', ANNA, [g('self', 8)], { scope: 'international' })
		]) {
			const plan = planLinks(rows, [other]).get('r1')!;
			expect(plan.candidates).toEqual([]);
			expect(plan.default).toBeNull();
			expect(plan.reason).toBe('none');
		}
		expect(
			planLinks([row('r1', null, [g('self', 8)])], [match('m1', null, [g('self', 8)])]).get('r1')!
				.candidates
		).toEqual([]);
	});

	it('does not offer a match that an earlier import claimed', () => {
		const plan = planLinks(
			[row('r1', ANNA, [g('self', 8)])],
			[match('m1', ANNA, [g('self', 8)], { claimed: true })]
		).get('r1')!;
		expect(plan.candidates).toEqual([]);
	});

	it('offers a match with the same partner but disagreeing or no shared grades as a near choice, never as a default', () => {
		const disagree = planLinks(
			[row('r1', ANNA, [g('self', 8)])],
			[match('m1', ANNA, [g('self', 5)])]
		).get('r1')!;
		expect(disagree.candidates.map((c) => c.tier)).toEqual(['near']);
		expect(disagree.default).toBeNull();
		expect(disagree.reason).toBe('near_only');
		const nothingShared = planLinks(
			[row('r1', ANNA, [g('self', 8)])],
			[match('m1', ANNA, [g('coach', 8)])]
		).get('r1')!;
		expect(nothingShared.candidates.map((c) => c.tier)).toEqual(['near']);
		expect(nothingShared.default).toBeNull();
		// One shared source that agrees and one that does not: not strict.
		const mixed = planLinks(
			[row('r1', ANNA, [g('self', 8), g('partner', 6)])],
			[match('m1', ANNA, [g('self', 8), g('partner', 9)])]
		).get('r1')!;
		expect(mixed.candidates[0].tier).toBe('near');
	});

	it('lists strict candidates before near ones', () => {
		const plan = planLinks(
			[row('r1', ANNA, [g('self', 8)])],
			[match('a-near', ANNA, [g('self', 4)]), match('b-strict', ANNA, [g('self', 8)])]
		).get('r1')!;
		expect(plan.candidates.map((c) => c.matchId)).toEqual(['b-strict', 'a-near']);
		expect(plan.default).toBe('b-strict');
	});

	it('gives no default when two matches qualify for one row', () => {
		const plan = planLinks(
			[row('r1', ANNA, [g('self', 8)])],
			[match('m1', ANNA, [g('self', 8)]), match('m2', ANNA, [g('self', 8.02)])]
		).get('r1')!;
		expect(plan.default).toBeNull();
		expect(plan.reason).toBe('ambiguous');
		expect(plan.candidates).toHaveLength(2);
	});

	it('gives no default to either of two rows that want the same match', () => {
		const plans = planLinks(
			[row('r1', ANNA, [g('self', 8)]), row('r2', ANNA, [g('self', 8)])],
			[match('m1', ANNA, [g('self', 8)])]
		);
		expect(plans.get('r1')!.default).toBeNull();
		expect(plans.get('r2')!.default).toBeNull();
		expect(plans.get('r1')!.reason).toBe('contested');
		expect(plans.get('r2')!.reason).toBe('contested');
		// The match is still offered to both, so the owner can decide.
		expect(plans.get('r1')!.candidates.map((c) => c.matchId)).toEqual(['m1']);
	});

	it('is the same whatever the order of the rows and matches', () => {
		const rows = [
			row('r1', ANNA, [g('self', 8)]),
			row('r2', ANNA, [g('self', 8)]),
			row('r3', BRAM, [g('self', 6), g('coach', 7)]),
			row('r4', ANNA, [g('self', 9)])
		];
		const matches = [
			match('m1', ANNA, [g('self', 8)]),
			match('m2', BRAM, [g('self', 6), g('coach', 7)]),
			match('m3', ANNA, [g('self', 9)]),
			match('m4', ANNA, [g('self', 3)])
		];
		const plain = planLinks(rows, matches);
		const reversed = planLinks([...rows].reverse(), [...matches].reverse());
		for (const { ref } of rows) expect(reversed.get(ref), ref).toEqual(plain.get(ref));
		expect(plain.get('r3')!.default).toBe('m2');
		expect(plain.get('r4')!.default).toBe('m3');
		expect(plain.get('r1')!.default).toBeNull();
	});

	it('caps the choices at eight', () => {
		const matches = Array.from({ length: 12 }, (_, i) =>
			match(`m${String(i).padStart(2, '0')}`, ANNA, [g('self', 5)])
		);
		expect(
			planLinks([row('r1', ANNA, [g('self', 8)])], matches).get('r1')!.candidates
		).toHaveLength(8);
	});
});
