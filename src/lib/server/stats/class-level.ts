// What a match's labels say about its age or gender group, competition and level. The labels are
// free text (RefAssist classes, tournament names, international categories), so this is a
// heuristic; what it cannot read is 'unknown'.

import { normalizeName } from '../../names';
import { UNKNOWN } from '../../stats-query';
import type { MatchFact } from './types';

const AGE = /(?:^|[^a-z0-9])(?:jo|mo|ho|do|o|u)[\s-]?(\d{1,2})(?!\d)/i;
const MASTERS_FROM = 30;

function groupOf(label: string): string | null {
	if (/master|veteran/i.test(label)) return 'Master';
	const age = Number(AGE.exec(label)?.[1] ?? 0);
	if (age >= MASTERS_FROM) return 'Master';
	if (age > 0) return `O${age}`;
	if (/\b(ladies|women'?s?|dames)\b/i.test(label)) return 'Dames';
	if (/\b(men|mens|heren)\b/i.test(label)) return 'Heren';
	return null;
}

/**
 * The group set on the competition, else the first label that names a group. The international category goes first, so 'Men' in the name
 * of a tournament does not override 'Ladies U18'.
 */
export function classGroup(fact: MatchFact): string {
	if (fact.competitionGroup) return fact.competitionGroup;
	const labels =
		fact.scope === 'international'
			? [fact.category, fact.classLabel, fact.competitionName]
			: [fact.competitionName, fact.classLabel, fact.category];
	for (const label of labels) {
		const group = label ? groupOf(label) : null;
		if (group) return group;
	}
	return UNKNOWN;
}

/** The competition without poule. The class label counts only without a competition. */
export function competitionLabel(fact: MatchFact): string | null {
	return fact.competitionName ?? fact.classLabel;
}

/** The level set on the competition, else 'Topklasse' of 'Jongens O14 - Topklasse'. */
export function levelLabel(fact: MatchFact): string | null {
	if (fact.competitionLevel) return fact.competitionLevel;
	const label = competitionLabel(fact);
	const at = label?.indexOf(' - ') ?? -1;
	return at < 0 ? null : label!.slice(at + 3).trim() || null;
}

export function competitionKey(fact: MatchFact): string {
	const label = competitionLabel(fact);
	return label ? normalizeName(label) : UNKNOWN;
}

export function levelKey(fact: MatchFact): string {
	const label = levelLabel(fact);
	return label ? normalizeName(label) : UNKNOWN;
}

/** Youth groups by age, then the adult groups, unknown last. */
export function compareClassGroups(a: string, b: string): number {
	const order = (group: string) => {
		if (/^O\d+$/.test(group)) return Number(group.slice(1));
		return 100 + ['Heren', 'Dames', 'Master', UNKNOWN].indexOf(group);
	};
	return order(a) - order(b);
}
