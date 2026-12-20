// Number formatting for display (nl-NL). Grades are shown with two decimals, as in docs/FORMS.md.

const grade = new Intl.NumberFormat('nl-NL', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

export function formatGrade(value: number): string {
	return grade.format(value);
}
