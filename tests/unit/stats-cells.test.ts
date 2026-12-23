import { describe, expect, it } from 'vitest';
import {
	dateCell,
	groupName,
	meanCell,
	meanText,
	rankCell
} from '../../src/lib/components/stats/cells';
import { formatAverage } from '../../src/lib/format';

describe('statistics cells', () => {
	it('shows an average in Dutch with one decimal and n', () => {
		expect(formatAverage(8.25)).toBe('8,3');
		expect(formatAverage(8)).toBe('8,0');
		expect(meanText({ value: 8.2, n: 31 })).toBe('8,2 (n=31)');
	});

	it('shows a dash without a link for no data, never 0', () => {
		expect(meanCell({ value: null, n: 0 }, 'stat=1')).toEqual({
			text: '–',
			sort: null,
			query: undefined
		});
		expect(dateCell(null, null)).toEqual({ text: '–', sort: null, matchId: undefined });
	});

	it('shows a tie as a tie, a date day first and the unknown group in Dutch', () => {
		expect(rankCell({ rank: 2, tied: true })).toEqual({ text: '2 (gedeeld)', sort: 2 });
		expect(rankCell({ rank: 2, tied: false }).text).toBe('2');
		expect(dateCell('2025-09-06', 'x')).toEqual({
			text: '06-09-2025',
			sort: '2025-09-06',
			matchId: 'x'
		});
		expect(groupName('unknown')).toBe('Onbekend');
		expect(groupName('O14')).toBe('O14');
	});
});
