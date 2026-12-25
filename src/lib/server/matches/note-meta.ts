// The line under a feedback note: who wrote it and when, and when it was last changed by hand.

import { formatDate } from '../../format';
import { fill } from '../../i18n/format';
import { nl } from '../../i18n/nl';
import { amsterdamDate } from '../../time';

export function noteMeta(note: {
	authorName: string | null;
	authoredAt: string | null;
	editedAt: string | null;
}): string {
	const date = (instant: string) => formatDate(amsterdamDate(instant));
	const { authorName: name, authoredAt, editedAt } = note;
	const written = name
		? authoredAt
			? fill(nl.matches.noteByOn, { name, date: date(authoredAt) })
			: fill(nl.matches.noteBy, { name })
		: authoredAt
			? fill(nl.matches.noteOn, { date: date(authoredAt) })
			: '';
	const edited = editedAt ? fill(nl.matches.noteEdited, { date: date(editedAt) }) : '';
	return [written, edited].filter(Boolean).join(' · ');
}
