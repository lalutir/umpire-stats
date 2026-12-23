import { describe, expect, it } from 'vitest';
import { itemStats } from '../../src/lib/server/stats/items';
import { fact, graded } from '../helpers/stats-facts';

// The shapes are the writers': PDF and match form store an object by item code, Excel an array in
// form order.
const pdf = fact({
	grades: [
		graded('self', 7.5, {
			formVersion: 'v2_1to5',
			itemScores: {
				wedstrijdmanagement: 4,
				toepassing_spelregels: 3,
				persoonlijkheid: 4,
				samenwerken: 4
			}
		}),
		graded('partner', 6, { formVersion: 'v2_1to5', itemScores: { algeheel_beeld: 3 } })
	]
});
const excel = fact({
	grades: [
		graded('self', 6.67, { formVersion: 'v1_1to3', itemScores: [2, 2, 2, 2] }),
		graded('coach', 8.4, { formVersion: 'v2_1to5', itemScores: [5, 4, 4, 4, 4] })
	]
});
const unusable = fact({
	grades: [
		// no version, an array of the wrong length, and no items at all
		graded('self', 8, { itemScores: { wedstrijdmanagement: 4 } }),
		graded('coach', 8, { formVersion: 'v2_1to5', itemScores: [4, 4, 4] }),
		graded('home_team', 8)
	]
});

describe('statistic 7: item scores', () => {
	const stats = itemStats([pdf, excel, unusable]);
	const row = (item: string) => stats.rows.find((entry) => entry.item === item)!.sources;

	it('normalises 1 to 3 and 1 to 5 scores before averaging', () => {
		// self wedstrijdmanagement: 4 of 5 = 8, 2 of 3 = 6.67; mean 7.33 over 2 matches
		expect(row('wedstrijdmanagement').self.n).toBe(2);
		expect(row('wedstrijdmanagement').self.value).toBeCloseTo((8 + 20 / 3) / 2, 10);
		// self toepassing_spelregels: 3 of 5 = 6, 2 of 3 = 6.67
		expect(row('toepassing_spelregels').self.value).toBeCloseTo((6 + 20 / 3) / 2, 10);
	});

	it('takes Positionering from coach forms and keeps the one item partner form apart', () => {
		expect(row('positionering').coach).toEqual({ value: 8, n: 1 });
		expect(row('positionering').self).toEqual({ value: null, n: 0 });
		expect(row('algeheel_beeld').partner).toEqual({ value: 6, n: 1 });
		expect(row('wedstrijdmanagement').coach).toEqual({ value: 10, n: 1 });
	});

	it('leaves out what it cannot read and reports the coverage', () => {
		expect(row('wedstrijdmanagement').home_team).toEqual({ value: null, n: 0 });
		expect(stats.coverage).toEqual({ covered: 2, total: 3 });
		expect(itemStats([]).rows).toEqual([]);
	});

	it('ignores a score outside the scale of its form', () => {
		const wrong = fact({
			grades: [graded('home_team', 8, { formVersion: 'v1_1to3', itemScores: [4, 3, 0] })]
		});
		// only toepassing_spelregels (3 of 3 = 10) is a score of this form
		expect(itemStats([wrong]).rows.map((entry) => entry.item)).toEqual(['toepassing_spelregels']);
	});
});
