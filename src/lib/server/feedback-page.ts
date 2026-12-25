// What the feedback pages share: the choices of the form and the posted values.

import { formatDate } from '../format';
import { nl } from '../i18n/nl';
import { readForm } from './auth/schemas';
import type { LinkedMatch } from './db/feedback-entries';

/** 'DD-MM-YYYY Home - Away', for a link or a choice. */
export function matchLabel(found: Pick<LinkedMatch, 'date' | 'name' | 'deleted'>): string {
	const date = found.date ? formatDate(found.date) : nl.feedback.noDate;
	const label = `${date} ${found.name ?? nl.matches.unknownTeams}`;
	return found.deleted ? `${label} ${nl.feedback.matchDeleted}` : label;
}

/** The posted text fields, whole: nothing is cut off, the schema judges the length. */
export async function postedValues(request: Request): Promise<Record<string, string>> {
	const values: Record<string, string> = {};
	for (const [key, value] of await readForm(request)) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}
