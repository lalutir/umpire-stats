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

const wallClockParts = new Intl.DateTimeFormat('en-US', {
	timeZone: LOCAL_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23'
});

/** Europe/Amsterdam wall clock at an instant, read back as if it were UTC (ms since the epoch). */
function wallClockAsUtc(instantMs: number): number {
	const parts = Object.fromEntries(
		wallClockParts.formatToParts(new Date(instantMs)).map((part) => [part.type, part.value])
	);
	return Date.UTC(
		Number(parts.year),
		Number(parts.month) - 1,
		Number(parts.day),
		Number(parts.hour),
		Number(parts.minute),
		Number(parts.second)
	);
}

/** A local date and time as the feedback forms print it: dd-mm-yyyy hh:mm (no time zone). */
export interface LocalDateTime {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
}

const DUTCH_DATE_TIME = /^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})$/;

/** Parses 'dd-mm-yyyy hh:mm'. Returns null for any other shape or an impossible date or time. */
export function parseDutchDateTime(value: string): LocalDateTime | null {
	const match = DUTCH_DATE_TIME.exec(value.trim());
	if (!match) return null;
	const [day, month, year, hour, minute] = match.slice(1).map(Number);
	if (month < 1 || month > 12 || hour > 23 || minute > 59 || year < 1900) return null;
	const probe = new Date(Date.UTC(year, month - 1, day));
	if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
	return { year, month, day, hour, minute };
}

/**
 * The UTC instant (ISO 8601, with milliseconds) of a wall-clock time in Europe/Amsterdam. Handles
 * the summer and winter offset. Throws RangeError for a time that does not exist (the hour skipped
 * when the clocks go forward); an ambiguous time (the hour repeated when they go back) gets the
 * first of the two.
 */
export function amsterdamLocalToInstant(local: LocalDateTime): string {
	const wanted = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
	// Amsterdam is UTC+1 (winter) or UTC+2 (summer): the instant is one of two candidates, and it
	// is a real one when the wall clock there reads back as the time asked for.
	const candidates = [wanted - 2 * 3_600_000, wanted - 3_600_000].filter(
		(instant) => wallClockAsUtc(instant) === wanted
	);
	if (candidates.length === 0) {
		throw new RangeError(
			`amsterdamLocalToInstant: ${local.year}-${local.month}-${local.day} ${local.hour}:${local.minute} does not exist in ${LOCAL_TIME_ZONE}`
		);
	}
	return new Date(Math.min(...candidates)).toISOString();
}

/**
 * The season a local date (YYYY-MM-DD) belongs to, as '2026-2027'. Seasons run from 1 August to 31
 * July, so one season holds the outdoor (autumn and spring) and the indoor (winter) competition.
 */
export function seasonLabelForDate(localDate: string): string {
	const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(localDate);
	if (!match) throw new RangeError(`seasonLabelForDate: not a YYYY-MM-DD date: ${localDate}`);
	const year = Number(match[1]);
	const start = Number(match[2]) >= 8 ? year : year - 1;
	return `${start}-${start + 1}`;
}
