// The overall grade of a match: the mean of the grades that were given. A grade that was not given
// is absent (null or undefined), never 0, so it must not pull the mean down. Tournament grades are
// not an input: statistics count them once per tournament, not once per match.
// Plain TypeScript with no imports (usable client-side).

export type MaybeGrade = number | null | undefined;

/**
 * Mean of the present grades on the 1 to 10 scale, unrounded; null when no grade is present.
 * Skips null, undefined and non-finite values.
 */
export function overallGrade(grades: Iterable<MaybeGrade>): number | null {
	let sum = 0;
	let count = 0;
	for (const grade of grades) {
		if (typeof grade !== 'number' || !Number.isFinite(grade)) continue;
		sum += grade;
		count += 1;
	}
	return count === 0 ? null : sum / count;
}
