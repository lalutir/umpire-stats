// Time helpers for CLAUDE.md rule 5: instants are stored as ISO 8601 UTC, and the match also keeps
// the local Europe/Amsterdam calendar date. Plain TypeScript with no imports (usable client-side).

export const LOCAL_TIME_ZONE = 'Europe/Amsterdam';

const localDateParts = new Intl.DateTimeFormat('en-US', {
	timeZone: LOCAL_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** Current instant as ISO 8601 UTC with milliseconds, e.g. 2026-09-12T13:05:09.123Z. */
export function nowIso(): string {
	return new Date().toISOString();
}

/** The Europe/Amsterdam calendar date (YYYY-MM-DD) of an instant. Throws RangeError if invalid. */
export function amsterdamDate(instant: Date | string | number): string {
	const date = instant instanceof Date ? instant : new Date(instant);
	if (Number.isNaN(date.getTime())) {
		throw new RangeError(`amsterdamDate: not a valid instant: ${String(instant)}`);
	}
	const parts = Object.fromEntries(
		localDateParts.formatToParts(date).map((part) => [part.type, part.value])
	);
	return `${parts.year}-${parts.month}-${parts.day}`;
}

const localDateTimeParts = new Intl.DateTimeFormat('nl-NL', {
	timeZone: LOCAL_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/**
 * An instant as Dutch local date and time for display, e.g. "12-09-2026 15:05" (Europe/Amsterdam,
 * 24-hour clock). Built from the parts so the output does not depend on the ICU version.
 * Throws RangeError if the instant is invalid.
 */
export function formatLocalDateTime(instant: Date | string | number): string {
	const date = instant instanceof Date ? instant : new Date(instant);
	if (Number.isNaN(date.getTime())) {
		throw new RangeError(`formatLocalDateTime: not a valid instant: ${String(instant)}`);
	}
	const parts = Object.fromEntries(
		localDateTimeParts.formatToParts(date).map((part) => [part.type, part.value])
	);
	return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute}`;
}
