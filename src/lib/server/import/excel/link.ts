// Which existing match does a sheet row belong to? The PDFs are imported first and carry date,
// teams and grades, but not cards; the sheet carries cards and the partner. A sheet row is linked to
// a PDF-created match when they agree on the season, the partner and the grades. A sheet and
// RefAssist spell a colleague differently, so a row names every person it could mean. This module
// only proposes: it reads nothing, writes nothing, and its answer does not depend on the order of
// the rows.
//
// A match is a strict candidate of a row when the season and the scope are equal, its partner is one
// of the persons the row could mean, at least one grade source is present on both sides, and every
// source present on both sides agrees to within SAME_GRADE. A match that has the season and the
// partner but whose grades do not agree (or have nothing in common) is a near candidate: offered as
// a choice, never as a default.
//
// A row gets a default link only when it has exactly ONE strict candidate and no other row has that
// match as a strict candidate as well. A match wanted by two rows, or a row with two matches to
// choose from, gets no default: both rows become new matches and are listed as decisions. A match
// already claimed by an earlier import is not a candidate at all.

import type { GradeSource, MatchScope } from '../../../enums';
import { SAME_GRADE } from '../execute';

export interface LinkableMatch {
	id: string;
	seasonId: string;
	scope: MatchScope;
	partnerId: string | null;
	/** An earlier import already linked a sheet row to this match. */
	claimed: boolean;
	grades: Array<{ source: GradeSource; score10: number }>;
}

export interface LinkableRow {
	/** Reference of the row (the decision key). */
	ref: string;
	seasonId: string;
	scope: MatchScope;
	/** The persons the partner name of the row could mean; empty when the name is new. */
	partnerIds: readonly string[];
	grades: Array<{ source: GradeSource; score10: number }>;
}

export interface LinkCandidate {
	matchId: string;
	tier: 'strict' | 'near';
	/** Per grade source present on both sides. */
	shared: Array<{ source: GradeSource; sheet: number; existing: number; equal: boolean }>;
}

export interface LinkPlan {
	candidates: LinkCandidate[];
	/** The match to link by default, or null (a new match). */
	default: string | null;
	/** Why there is no default although there is a strict candidate. */
	reason: 'none' | 'ambiguous' | 'contested' | 'near_only' | null;
}

export const MAX_LINK_CHOICES = 8;

function candidateOf(row: LinkableRow, match: LinkableMatch): LinkCandidate | null {
	if (match.claimed || match.partnerId === null || !row.partnerIds.includes(match.partnerId)) {
		return null;
	}
	if (match.seasonId !== row.seasonId || match.scope !== row.scope) return null;
	const shared: LinkCandidate['shared'] = [];
	for (const grade of row.grades) {
		const existing = match.grades.find((entry) => entry.source === grade.source);
		if (!existing) continue;
		shared.push({
			source: grade.source,
			sheet: grade.score10,
			existing: existing.score10,
			equal: Math.abs(existing.score10 - grade.score10) <= SAME_GRADE
		});
	}
	const strict = shared.length > 0 && shared.every((entry) => entry.equal);
	return { matchId: match.id, tier: strict ? 'strict' : 'near', shared };
}

export function planLinks(rows: LinkableRow[], matches: LinkableMatch[]): Map<string, LinkPlan> {
	const perRow = new Map<string, LinkCandidate[]>();
	const wantedBy = new Map<string, Set<string>>();
	for (const row of rows) {
		const candidates = matches
			.map((match) => candidateOf(row, match))
			.filter((candidate): candidate is LinkCandidate => candidate !== null)
			.sort(
				(a, b) =>
					(a.tier === b.tier ? 0 : a.tier === 'strict' ? -1 : 1) ||
					b.shared.filter((entry) => entry.equal).length -
						a.shared.filter((entry) => entry.equal).length ||
					a.matchId.localeCompare(b.matchId)
			);
		perRow.set(row.ref, candidates);
		for (const candidate of candidates) {
			if (candidate.tier !== 'strict') continue;
			const claimants = wantedBy.get(candidate.matchId) ?? new Set<string>();
			claimants.add(row.ref);
			wantedBy.set(candidate.matchId, claimants);
		}
	}

	const plans = new Map<string, LinkPlan>();
	for (const row of rows) {
		const candidates = perRow.get(row.ref) ?? [];
		const strict = candidates.filter((candidate) => candidate.tier === 'strict');
		let chosen: string | null = null;
		let reason: LinkPlan['reason'] = null;
		if (candidates.length === 0) reason = 'none';
		else if (strict.length === 0) reason = 'near_only';
		else if (strict.length > 1) reason = 'ambiguous';
		else if ((wantedBy.get(strict[0].matchId)?.size ?? 0) > 1) reason = 'contested';
		else chosen = strict[0].matchId;
		plans.set(row.ref, {
			candidates: candidates.slice(0, MAX_LINK_CHOICES),
			default: chosen,
			reason
		});
	}
	return plans;
}
