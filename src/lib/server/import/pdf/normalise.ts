// Normalise step of the feedback PDF import: a ParsedForm (text as printed) becomes what the
// database wants: the kick-off as a UTC instant plus the local date, the season, the class without
// poule, the venue and pitch or hall, the discipline derived from the pitch or hall, the result as
// two numbers, and the grade as a match_grade input. Pure, no database. See docs/FORMS.md.

import { createHash } from 'node:crypto';
import type { Discipline, GradeSource } from '../../../enums';
import { cleanName, normalizeName } from '../../../names';
import {
	amsterdamDate,
	amsterdamLocalToInstant,
	parseDutchDateTime,
	seasonLabelForDate
} from '../../../time';
import { gradeSourceFor, type FormKind } from './forms';
import type { ParsedForm } from './parse';

export interface NormalisedMatch {
	/** Natural key of the match: the same for every form of one match. */
	key: string;
	/** Stable id of the match in this source, for match.external_id. */
	externalId: string;
	kickoffAt: string;
	matchDate: string;
	seasonLabel: string;
	home: string;
	away: string;
	/** The class as printed ('Jongens O14 - Topklasse'): the competition for statistics. */
	classLabel: string | null;
	poule: string | null;
	venueName: string | null;
	city: string | null;
	/** What was in the bracket after the venue: 'Hal X2', 'veld 3'. */
	hallOrPitch: string | null;
	/** indoor for a hall, outdoor for a pitch ("veld"), otherwise unknown. */
	discipline: Discipline | null;
	homeScore: number | null;
	awayScore: number | null;
}

export interface NormalisedGrade {
	source: GradeSource;
	score10: number;
	formVersion: ParsedForm['formVersion'];
	/** Scores keyed by item code, e.g. { wedstrijdmanagement: 4, ... }. */
	itemScores: Record<string, number>;
	rawTotal: number;
	rawMax: number;
	note: string | null;
	submittedAt: string | null;
	/** Name as printed on the form; null on a team form. */
	authorName: string | null;
}

export interface NormalisedForm {
	kind: FormKind;
	match: NormalisedMatch;
	grade: NormalisedGrade;
	/** The umpire the forms are about: the owner. */
	subjectName: string | null;
	/** The two umpires of the match as printed in the people block (null: not published). */
	umpires: Array<string | null>;
	coachName: string | null;
	/** Role labels of the people block besides the umpires and the coach, as printed. */
	officials: string[];
	warnings: string[];
}

const BRACKET = /\[([^\]]*)\]\s*$/;
// Street - 1234 AB City: the city is what follows the postcode.
const CITY = /\b\d{4}\s?[A-Z]{2}\s+(.+)$/;
const RESULT = /^(\d+)\s*-\s*(\d+)(?:\s*\(\d+\s*-\s*\d+\))?$/;
const ROLE_UMPIRE = /^scheidsrechter\s*[12]$/i;

/**
 * Hal at the start of the bracket means indoor, "veld" anywhere in it means outdoor, everything
 * else (a sponsor name, no bracket) is unknown (docs/FORMS.md, "Discipline").
 */
export function disciplineFromBracket(bracket: string | null): Discipline | null {
	if (bracket === null) return null;
	const text = bracket.trim();
	if (/^hal(\s|$|\d)/i.test(text)) return 'indoor';
	if (/veld/i.test(text)) return 'outdoor';
	return null;
}

export function externalIdFor(kickoffAt: string, home: string, away: string): string {
	const key = `${kickoffAt}|${normalizeName(home)}|${normalizeName(away)}`;
	return `pdf:${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
}

function splitAccommodation(value: string | null): { venue: string | null; bracket: string | null } {
	if (!value) return { venue: null, bracket: null };
	const bracket = BRACKET.exec(value);
	if (!bracket) return { venue: cleanName(value) || null, bracket: null };
	const venue = cleanName(value.slice(0, bracket.index));
	return { venue: venue || null, bracket: bracket[1].trim() || null };
}

/** Throws RangeError for a date that cannot be read (a time that does not exist in Amsterdam). */
export function normaliseForm(form: ParsedForm): NormalisedForm {
	const warnings = [...form.warnings];
	const start = parseDutchDateTime(form.match.startLocal);
	if (!start) throw new RangeError(`Not a date: ${form.match.startLocal}`);
	const kickoffAt = amsterdamLocalToInstant(start);
	const matchDate = amsterdamDate(kickoffAt);

	const home = cleanName(form.match.home);
	const away = cleanName(form.match.away);
	const { venue, bracket } = splitAccommodation(form.match.accommodation);
	const discipline = disciplineFromBracket(bracket);
	if (discipline === null) warnings.push('discipline_unknown');

	let homeScore: number | null = null;
	let awayScore: number | null = null;
	if (form.match.result) {
		const result = RESULT.exec(form.match.result.trim());
		if (result) {
			homeScore = Number(result[1]);
			awayScore = Number(result[2]);
			if (/\(/.test(form.match.result)) warnings.push('result_shootout');
		} else {
			warnings.push('result_unreadable');
		}
	}

	const source = gradeSourceFor(form.kind, form.author.side);
	if (!source) throw new RangeError('A team form needs a side');

	const umpires = form.people
		.filter((person) => ROLE_UMPIRE.test(person.role.trim()))
		.map((person) => (person.name ? cleanName(person.name) : null));
	const coach = form.people.find((person) => /^scheids(rechters)?coach$/i.test(person.role.trim()));

	return {
		kind: form.kind,
		match: {
			key: `${kickoffAt}|${normalizeName(home)}|${normalizeName(away)}`,
			externalId: externalIdFor(kickoffAt, home, away),
			kickoffAt,
			matchDate,
			seasonLabel: seasonLabelForDate(matchDate),
			home,
			away,
			classLabel: form.match.klasse ? cleanName(form.match.klasse) : null,
			poule: form.match.poule ? cleanName(form.match.poule) : null,
			venueName: venue,
			city: form.match.address ? (CITY.exec(form.match.address)?.[1]?.trim() ?? null) : null,
			hallOrPitch: bracket,
			discipline,
			homeScore,
			awayScore
		},
		grade: {
			source,
			score10: form.score10,
			formVersion: form.formVersion,
			itemScores: Object.fromEntries(form.items.map((item) => [item.code, item.score])),
			rawTotal: form.rawTotal,
			rawMax: form.rawMax,
			note: form.note,
			submittedAt: form.submittedAtLocal
				? amsterdamLocalToInstant(parseDutchDateTime(form.submittedAtLocal)!)
				: null,
			authorName: form.author.name ? cleanName(form.author.name) : null
		},
		subjectName: form.subjectName ? cleanName(form.subjectName) : null,
		umpires,
		coachName: coach?.name ? cleanName(coach.name) : null,
		officials: form.people
			.map((person) => cleanName(person.role))
			.filter((role) => !ROLE_UMPIRE.test(role) && !/coach/i.test(role)),
		warnings
	};
}
