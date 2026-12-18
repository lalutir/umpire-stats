import { describe, expect, it } from 'vitest';
import { overallGrade } from '../../src/lib/overall-grade';

// docs/EXCEL-LAYOUT.md documents the formula patterns of the owner's sheet (grade = raw points /
// divider, and the overall = AVERAGE of the grades that are present) but contains no complete row
// with an expected overall. The cases below are therefore hand-computed from those patterns, plus
// the coach example from docs/FORMS.md (5 items on the 1 to 5 form: (5+4+4+4+4)/2.5 = 8.4).
describe('overallGrade', () => {
	it('is the mean of the grades that are present (hand-computed, four sources)', () => {
		const self = 16 / 2; // =16/2 -> 8
		const partner = (3 + 4 + 4 + 3) / 2; // =(3+4+4+3)/2 -> 7
		const coach = (5 + 4 + 4 + 4 + 4) / 2.5; // -> 8.4
		const home = 12 / 1.5; // -> 8
		expect(self).toBe(8);
		expect(partner).toBe(7);
		expect(coach).toBeCloseTo(8.4, 10);
		expect(home).toBe(8);
		// (8 + 7 + 8.4 + 8) / 4 = 31.4 / 4 = 7.85
		expect(overallGrade([self, partner, coach, home, null])).toBeCloseTo(7.85, 10);
	});

	it('equals the grade itself when only one is present', () => {
		expect(overallGrade([8])).toBe(8);
		expect(overallGrade([null, 7.5, undefined])).toBe(7.5);
	});

	it('ignores null and undefined and never counts a missing grade as 0', () => {
		// old forms: 11/1.2 and 8/0.9 (both about 9.17 and 8.89), partner and coach missing
		const self = 11 / 1.2;
		const home = 8 / 0.9;
		expect(overallGrade([self, null, undefined, home])).toBeCloseTo((self + home) / 2, 10);
		expect(overallGrade([self, null, null, null, null])).toBeCloseTo(self, 10);
	});

	it('returns null, not 0, when no grade is present', () => {
		expect(overallGrade([])).toBeNull();
		expect(overallGrade([null, undefined, null])).toBeNull();
	});

	it('skips values that are not finite numbers', () => {
		expect(overallGrade([Number.NaN, 8, Infinity])).toBe(8);
	});

	it('does not round: callers decide how to display it', () => {
		expect(overallGrade([7, 8, 8])).toBeCloseTo(23 / 3, 12);
	});

	it('accepts any iterable', () => {
		expect(overallGrade(new Set([6, 8]))).toBe(7);
	});
});
