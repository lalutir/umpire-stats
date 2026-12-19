import { describe, expect, it } from 'vitest';
import { amsterdamDate, formatLocalDateTime, nowIso } from '../../src/lib/time';

describe('amsterdamDate', () => {
	it('returns the local calendar date in winter time (UTC+1)', () => {
		expect(amsterdamDate('2026-01-15T12:00:00Z')).toBe('2026-01-15');
		// 23:30 UTC is already the next day in Amsterdam
		expect(amsterdamDate('2026-01-15T23:30:00Z')).toBe('2026-01-16');
	});

	it('returns the local calendar date in summer time (UTC+2)', () => {
		expect(amsterdamDate('2026-07-01T12:00:00Z')).toBe('2026-07-01');
		expect(amsterdamDate('2026-07-01T22:30:00Z')).toBe('2026-07-02');
		expect(amsterdamDate('2026-07-01T21:59:59Z')).toBe('2026-07-01');
	});

	it('is correct on both daylight saving switch days', () => {
		// 2026-03-29: clocks go forward at 01:00 UTC. 00:30 UTC is still 01:30 local, same day.
		expect(amsterdamDate('2026-03-28T23:30:00Z')).toBe('2026-03-29');
		expect(amsterdamDate('2026-03-29T21:59:00Z')).toBe('2026-03-29');
		expect(amsterdamDate('2026-03-29T22:00:00Z')).toBe('2026-03-30');
		// 2026-10-25: clocks go back at 01:00 UTC. 22:59 UTC is 23:59 local (UTC+1) on the 25th.
		expect(amsterdamDate('2026-10-24T22:00:00Z')).toBe('2026-10-25');
		expect(amsterdamDate('2026-10-25T22:59:00Z')).toBe('2026-10-25');
		expect(amsterdamDate('2026-10-25T23:00:00Z')).toBe('2026-10-26');
	});

	it('accepts a Date or epoch milliseconds', () => {
		const instant = Date.UTC(2026, 8, 12, 9, 0, 0);
		expect(amsterdamDate(instant)).toBe('2026-09-12');
		expect(amsterdamDate(new Date(instant))).toBe('2026-09-12');
	});

	it('throws a RangeError for an invalid instant', () => {
		expect(() => amsterdamDate('not a date')).toThrow(RangeError);
		expect(() => amsterdamDate(Number.NaN)).toThrow(RangeError);
	});
});

describe('nowIso', () => {
	it('returns ISO 8601 UTC with milliseconds', () => {
		expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
	});
});

describe('formatLocalDateTime', () => {
	it('formats an instant as dd-MM-yyyy HH:mm in Europe/Amsterdam', () => {
		// winter time, UTC+1
		expect(formatLocalDateTime('2026-01-15T12:05:00Z')).toBe('15-01-2026 13:05');
		// summer time, UTC+2
		expect(formatLocalDateTime('2026-09-12T13:05:09.123Z')).toBe('12-09-2026 15:05');
	});

	it('moves to the next local day after 22:00 or 23:00 UTC', () => {
		expect(formatLocalDateTime('2026-07-01T22:30:00Z')).toBe('02-07-2026 00:30');
		expect(formatLocalDateTime('2026-01-15T23:30:00Z')).toBe('16-01-2026 00:30');
	});

	it('follows the daylight saving switches', () => {
		// 2026-03-29 01:00 UTC: 02:00 local does not exist, the clock jumps to 03:00
		expect(formatLocalDateTime('2026-03-29T00:59:00Z')).toBe('29-03-2026 01:59');
		expect(formatLocalDateTime('2026-03-29T01:00:00Z')).toBe('29-03-2026 03:00');
		// 2026-10-25 01:00 UTC: 03:00 local goes back to 02:00
		expect(formatLocalDateTime('2026-10-25T00:59:00Z')).toBe('25-10-2026 02:59');
		expect(formatLocalDateTime('2026-10-25T01:00:00Z')).toBe('25-10-2026 02:00');
	});

	it('shows midnight as 00:00, never 24:00', () => {
		expect(formatLocalDateTime('2026-01-14T23:00:00Z')).toBe('15-01-2026 00:00');
	});

	it('accepts a Date or epoch milliseconds and throws a RangeError for an invalid instant', () => {
		const instant = Date.UTC(2026, 8, 12, 9, 0, 0);
		expect(formatLocalDateTime(instant)).toBe('12-09-2026 11:00');
		expect(formatLocalDateTime(new Date(instant))).toBe('12-09-2026 11:00');
		expect(() => formatLocalDateTime('not a date')).toThrow(RangeError);
	});
});
