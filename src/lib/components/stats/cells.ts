// The cells of the statistics tables: what is shown, what it sorts by and where it links to.

import { formatAverage, formatDate, formatGap } from '$lib/format';
import { nl } from '$lib/i18n/nl';
import type { Mean } from '$lib/server/stats/types';
import { UNKNOWN, type StatItem } from '$lib/stats-query';

export interface Cell {
	text: string;
	/** null sorts last. */
	sort: string | number | null;
	/** Query string of the match list behind the number. */
	query?: string;
	/** A single match to open. */
	matchId?: string;
	/** A colleague page to open, with the query string of the filters. */
	colleague?: { id: string; query: string };
}

export interface Row {
	key: string;
	cells: Cell[];
}

export const textCell = (text: string): Cell => ({ text, sort: text });

export const countCell = (count: number, query: string): Cell => ({
	text: String(count),
	sort: count,
	query
});

export const meanText = (mean: Mean): string =>
	mean.value === null
		? nl.stats.none
		: nl.stats.mean.replace('{value}', formatAverage(mean.value)).replace('{n}', String(mean.n));

export const meanCell = (mean: Mean, query: string): Cell => ({
	text: meanText(mean),
	sort: mean.value,
	query: mean.value === null ? undefined : query
});

export const rankCell = ({ rank, tied }: { rank: number; tied: boolean }): Cell => ({
	text: tied ? nl.stats.rankTied.replace('{rank}', String(rank)) : String(rank),
	sort: rank
});

/** The name of a group row; the group of the matches without a value has its own. */
export const groupName = (key: string, label: string = key): string =>
	key === UNKNOWN ? nl.stats.unknown : label;

export const dateCell = (date: string | null, matchId: string | null = null): Cell => ({
	text: date ? formatDate(date) : nl.stats.none,
	sort: date,
	matchId: matchId ?? undefined
});

export const gapCell = (gap: Mean, query: string): Cell => ({
	text:
		gap.value === null
			? nl.stats.none
			: nl.stats.mean.replace('{value}', formatGap(gap.value)).replace('{n}', String(gap.n)),
	sort: gap.value,
	query: gap.value === null ? undefined : query
});

/** A part of a whole as a whole percentage. */
export function percentCell(part: number, whole: number): Cell {
	if (whole === 0) return { text: nl.stats.none, sort: null };
	const value = Math.round((part / whole) * 100);
	return { text: nl.stats.percent.replace('{value}', String(value)), sort: value };
}

export const matchCell = (text: string | null, matchId: string): Cell => ({
	text: text ?? nl.stats.unnamed,
	sort: text,
	matchId
});

export const itemName = (item: StatItem): string =>
	item === 'algeheel_beeld' ? nl.stats.items.overallItem : nl.matches.items[item];
