import { describe, expect, it } from 'vitest';
import { amsterdamDate, nowIso } from '../../src/lib/time';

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
