// How the report writes its numbers: as on the statistics and feedback pages, and never a 0 where
// there is no data.

import { changeText } from '$lib/components/feedback-text';
import { groupName, meanText } from '$lib/components/stats/cells';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import type { Coverage, Mean } from '$lib/server/stats/types';

export const basedOn = (what: string, { covered, total }: Coverage) =>
	fill(nl.report.basedOn, { what, covered, total });

/** The mean of this period, of the previous season and the change between them. */
export const comparison = (row: { current: Mean; previous: Mean; change: number | null }) => [
	meanText(row.current),
	meanText(row.previous),
	changeText(row.change)
];

export const countRows = (rows: readonly { key: string; label?: string; count: number }[]) =>
	rows.map((row) => [groupName(row.key, row.label), String(row.count)]);
