// How the feedback summary is written, on the feedback page and in the season report.

import { formatAverage, formatGap } from '$lib/format';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';

/** A number with its n; too little data instead of a number that is not there. */
export const measureText = (
	measure: { value: number | null; n: number },
	format = formatAverage
) =>
	measure.value === null
		? fill(nl.feedback.tooLittleN, { n: measure.n })
		: fill(nl.feedback.value, { value: format(measure.value), n: measure.n });

export const changeText = (change: number | null) =>
	change === null ? nl.feedback.tooLittle : formatGap(change);

export const itemNames = (keys: readonly (keyof typeof nl.matches.items)[]) =>
	keys.map((key) => nl.matches.items[key]).join(', ');

/** Who a remark is from, with the name when there is one to show. */
export const fromText = (from: keyof typeof nl.feedback.froms, name: string | null) =>
	name ? `${nl.feedback.froms[from]}: ${name}` : nl.feedback.froms[from];

/** The line above a quote; a part that is not there leaves no separator behind. */
export const sourceLine = (...parts: (string | null | undefined)[]) =>
	parts.filter(Boolean).join(' · ');
