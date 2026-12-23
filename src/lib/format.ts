// Number formatting for display (nl-NL). Grades are shown with two decimals, as in docs/FORMS.md.

const grade = new Intl.NumberFormat('nl-NL', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

export function formatGrade(value: number): string {
	return grade.format(value);
}

const average = new Intl.NumberFormat('nl-NL', {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1
});

/** An average in the statistics: one decimal (docs/STATISTICS.md, "8,2 (n=31)"). */
export function formatAverage(value: number): string {
	return average.format(value);
}

const gap = new Intl.NumberFormat('nl-NL', {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
	signDisplay: 'exceptZero'
});

/** A difference between two averages, with its sign. */
export function formatGap(value: number): string {
	return gap.format(value);
}

/** A stored YYYY-MM-DD date as DD-MM-YYYY. */
export function formatDate(date: string): string {
	return date.split('-').reverse().join('-');
}
