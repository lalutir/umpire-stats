// The Dutch text of an error code of the match form, for the form and for the outbox list.

import type { FeedbackSource } from './feedback-items';
import { fill } from './i18n/format';
import { nl } from './i18n/nl';

export function fieldLabel(field: string): string {
	if (field.startsWith('grade.')) {
		const [, source, , item] = field.split('.');
		const name = nl.matches.sources[source as FeedbackSource];
		if (field.endsWith('.note')) return fill(nl.matches.noteOf, { source: name });
		return item ? `${name}, ${(nl.matches.items as Record<string, string>)[item]}` : name;
	}
	const labels: Record<string, unknown> = nl.matches;
	const label = labels[field];
	return typeof label === 'string' ? label : '';
}

export function errorText(field: string, code: string): string {
	const text = (nl.matches.errors as Record<string, string>)[code] ?? nl.matches.errors.invalid;
	return fill(text, { field: fieldLabel(field) });
}
