import { describe, expect, it } from 'vitest';
import { venueStats } from '../../src/lib/server/stats/venues';
import { fact } from '../helpers/stats-facts';

const park = { key: 'proefpark', name: 'Proefpark' };
const facts = [
	fact({ venue: park, hall: 'Veld 1' }),
	fact({ venue: park, hall: 'veld  1' }),
	fact({ venue: park }),
	fact({ venue: { key: 'sporthal', name: 'Sporthal' }, hall: 'Veld 1' }),
	fact()
];

describe('statistic 15: venues', () => {
	it('counts per venue and per hall of a venue', () => {
		const stats = venueStats(facts);
		expect(stats.venues.map((row) => [row.label, row.count, row.rank])).toEqual([
			['Proefpark', 3, 1],
			['Sporthal', 1, 2]
		]);
		expect(stats.halls.map((row) => [row.venue, row.hall, row.count])).toEqual([
			['proefpark', 'veld 1', 2],
			['sporthal', 'veld 1', 1]
		]);
		expect(stats.coverage).toEqual({ covered: 4, total: 5 });
		expect(venueStats([]).venues).toEqual([]);
	});
});
