// Splits a competition text into the competition (one per season) and the round of a cup or
// championship, which is kept on the match (docs/IMPORT.md, "Competition and round"). Used by the
// RefAssist import, the feedback PDF import and the move of older PDF cup matches. Pure.
//
// A league keeps the whole text ('Heren - 2e klasse'), the name the PDF import has always used, so
// men's and women's leagues stay apart and existing competitions are reused (ADR 0009).

import { cleanName } from '../../names';

export interface CompetitionSplit {
	competition: string;
	round: string | null;
	/** The text as printed (spacing cleaned), for match.class_label. */
	classLabel: string | null;
}

const CUP = /\bcup\b/i;
// The round at the end of a cup name. The leftmost match wins, so 'Halve finales' is one round.
const CUP_ROUND =
	/\s+(ronde \d{1,2}|(?:achtste|kwart|halve|\d{1,2}e)[ -]?finales?|troostfinale|finale)$/i;
// What a championship calls a part of itself; 'Heren - 2e klasse' on the same days does not match.
export const PHASE = /fase|finale|ronde/i;

/** `tournament` is the name of the tournament card whose dates the match falls on, or null. */
export function splitCompetition(text: string, tournament: string | null): CompetitionSplit {
	const whole = cleanName(text);
	const classLabel = whole || null;
	const dash = whole.indexOf(' - ');
	const prefix = dash < 0 ? '' : whole.slice(0, dash);
	const rest = dash < 0 ? whole : whole.slice(dash + 3);

	if (CUP.test(whole)) {
		const round = CUP_ROUND.exec(rest);
		if (round && round.index > 0) {
			return { competition: rest.slice(0, round.index), round: round[1], classLabel };
		}
	} else if (tournament && /^nk\b/i.test(cleanName(tournament)) && prefix && PHASE.test(rest)) {
		return { competition: `NK ${prefix}`, round: rest, classLabel };
	}
	return { competition: whole, round: null, classLabel };
}
