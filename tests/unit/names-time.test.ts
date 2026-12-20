import { describe, expect, it } from 'vitest';
import { cleanName, nameSimilarity, normalizeName, splitTeamName } from '../../src/lib/names';
import {
	amsterdamDate,
	amsterdamLocalToInstant,
	parseDutchDateTime,
	seasonLabelForDate
} from '../../src/lib/time';

describe('normalizeName', () => {
	it('ignores case, accents and spacing', () => {
		expect(normalizeName('  Zoë   HC ')).toBe('zoe hc');
		expect(normalizeName('Pinoké')).toBe(normalizeName('pinoke'));
		expect(normalizeName('Test\u00a0Name')).toBe('test name');
	});

	it('keeps the displayed name readable', () => {
		expect(cleanName('  Zoë   HC ')).toBe('Zoë HC');
	});
});

describe('nameSimilarity', () => {
	it('is 1 for the same name and 0 for an empty one', () => {
		expect(nameSimilarity('Test Anna', 'test  ANNA')).toBe(1);
		expect(nameSimilarity('', 'Test')).toBe(0);
		expect(nameSimilarity('', '')).toBe(0);
	});

	it('recognises a shortened name of the same person', () => {
		expect(nameSimilarity('Test', 'Test Anna Voorbeeld')).toBe(0.9);
		expect(nameSimilarity('Test A. Voorbeeld', 'Test Anna Voorbeeld')).toBe(0.9);
	});

	it('scores a typo high and different names low', () => {
		expect(nameSimilarity('Test Voorbeeld', 'Test Voorbeld')).toBeGreaterThan(0.9);
		expect(nameSimilarity('Test Anna', 'Voorbeeld Bea')).toBeLessThan(0.5);
	});
});

describe('splitTeamName', () => {
	it.each([
		['Klein Zwitserland JO14-1', 'Klein Zwitserland', 'JO14-1'],
		['Test HC D1', 'Test HC', 'D1'],
		['Test HC MO18-2', 'Test HC', 'MO18-2'],
		['Test HC DO25-1', 'Test HC', 'DO25-1']
	])('splits %s', (name, club, code) => {
		expect(splitTeamName(name)).toEqual({ clubName: club, teamCode: code });
	});

	it('leaves a name without a team code alone', () => {
		expect(splitTeamName('Testland Heren')).toEqual({ clubName: null, teamCode: null });
		expect(splitTeamName('D1')).toEqual({ clubName: null, teamCode: null });
	});
});

describe('parseDutchDateTime', () => {
	it('reads dd-mm-yyyy hh:mm', () => {
		expect(parseDutchDateTime('13-09-2026 10:30')).toEqual({
			year: 2026,
			month: 9,
			day: 13,
			hour: 10,
			minute: 30
		});
	});

	it.each([
		'31-02-2026 10:00',
		'13-13-2026 10:00',
		'13-09-2026 24:00',
		'13-09-26 10:00',
		'2026-09-13'
	])('rejects %s', (value) => {
		expect(parseDutchDateTime(value)).toBeNull();
	});
});

describe('amsterdamLocalToInstant', () => {
	const at = (value: string) => amsterdamLocalToInstant(parseDutchDateTime(value)!);

	it('uses CEST (UTC+2) in summer and CET (UTC+1) in winter', () => {
		expect(at('13-09-2026 10:30')).toBe('2026-09-13T08:30:00.000Z');
		expect(at('13-12-2026 19:45')).toBe('2026-12-13T18:45:00.000Z');
	});

	it('is right on the days the clocks change (2026: 29 March and 25 October)', () => {
		expect(at('29-03-2026 01:59')).toBe('2026-03-29T00:59:00.000Z');
		expect(at('29-03-2026 03:00')).toBe('2026-03-29T01:00:00.000Z');
		expect(at('25-10-2026 01:59')).toBe('2026-10-24T23:59:00.000Z');
		expect(at('25-10-2026 03:00')).toBe('2026-10-25T02:00:00.000Z');
	});

	it('refuses a time that does not exist and takes the first of a repeated one', () => {
		expect(() => at('29-03-2026 02:30')).toThrow(RangeError);
		expect(at('25-10-2026 02:30')).toBe('2026-10-25T00:30:00.000Z');
	});

	it('round-trips with amsterdamDate: a late kick-off keeps its local date', () => {
		expect(amsterdamDate(at('13-09-2026 00:30'))).toBe('2026-09-13');
		expect(amsterdamDate(at('13-12-2026 23:59'))).toBe('2026-12-13');
	});
});

describe('seasonLabelForDate', () => {
	it.each([
		['2026-09-13', '2026-2027'],
		['2027-06-20', '2026-2027'],
		['2026-07-31', '2025-2026'],
		['2026-08-01', '2026-2027'],
		['2026-12-13', '2026-2027'],
		['2027-01-26', '2026-2027']
	])('%s is in %s', (date, label) => {
		expect(seasonLabelForDate(date)).toBe(label);
	});

	it('rejects a malformed date', () => {
		expect(() => seasonLabelForDate('13-09-2026')).toThrow(RangeError);
	});
});
