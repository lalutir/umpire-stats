// Tournament grades from the international sheet (docs/EXCEL-LAYOUT.md, answer 3): the owner gets
// one grade per tournament and season, and types it on every match row of that tournament. So one
// competition in one season with the same Cijfer typed on all its typed rows is ONE tournament
// grade, not one grade per match.
//
//   - Only a typed Cijfer counts. A formula or an empty cell neither counts nor contradicts.
//   - All typed values equal: one grade. Differing typed values: no grade, the group is reported
//     so the owner sees it. No typed value: nothing.
//   - A row without a competition belongs to no tournament.
//   - The per-match Cijfer stays on the match as legacy_overall_grade; it is never a match_grade.

import { cleanName, normalizeName } from '../../../names';

export interface TournamentRow {
	/** '2025-2026'. */
	season: string;
	competition: string | null;
	/** The sheet's Cijfer of the row. */
	legacy: number | null;
	/** The Cijfer is a typed number, not a formula. */
	legacyTyped: boolean;
}

export interface TournamentGroup {
	/** Identifies the group: the season and the normalised competition. */
	key: string;
	season: string;
	/** The competition as the first row spells it. */
	competition: string;
	/** Rows of the group, typed or not. */
	rows: number;
	/** The typed values found, in sheet order. */
	typed: number[];
	status: 'grade' | 'mixed' | 'none';
	/** The tournament grade when status is 'grade'. */
	score10: number | null;
}

const EQUAL = 1e-9;

export function tournamentKey(season: string, competition: string): string {
	return `${season}|${normalizeName(cleanName(competition))}`;
}

export function groupTournaments(rows: TournamentRow[]): TournamentGroup[] {
	const groups = new Map<string, TournamentGroup>();
	for (const row of rows) {
		if (!row.competition) continue;
		const competition = cleanName(row.competition);
		if (competition === '') continue;
		const key = tournamentKey(row.season, competition);
		let group = groups.get(key);
		if (!group) {
			group = { key, season: row.season, competition, rows: 0, typed: [], status: 'none', score10: null };
			groups.set(key, group);
		}
		group.rows += 1;
		if (row.legacyTyped && row.legacy !== null) group.typed.push(row.legacy);
	}
	for (const group of groups.values()) {
		if (group.typed.length === 0) continue;
		const first = group.typed[0];
		if (group.typed.every((value) => Math.abs(value - first) < EQUAL)) {
			group.status = 'grade';
			group.score10 = first;
		} else {
			group.status = 'mixed';
		}
	}
	return [...groups.values()];
}
