// Fills the {placeholders} of a string from nl.ts. The strings stay plain data (tests/unit/i18n
// pins that), so a translation only has to replace text. Plural forms are separate keys (one, many).

export function fill(template: string, values: Record<string, string | number>): string {
	return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
		key in values ? String(values[key]) : whole
	);
}
