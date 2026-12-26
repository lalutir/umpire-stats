// Which match an assignment is: the same two countries (the report prints codes, the sheet names)
// and, where both sides say it, the same age group, gender and IMC grade. Pure functions.

import { normalizeName } from '../../../names';
import type { Assignment, MatchChoice } from './types';

/** Hockey country codes as they appear on tournament reports, with the names a match may hold. */
const COUNTRIES: Record<string, string[]> = {
	ARG: ['Argentina'],
	AUS: ['Australia'],
	AUT: ['Austria'],
	BAR: ['Barbados'],
	BEL: ['Belgium'],
	BER: ['Bermuda'],
	BRA: ['Brazil'],
	CAN: ['Canada'],
	CHI: ['Chile'],
	CHN: ['China'],
	CZE: ['Czech Republic', 'Czechia'],
	DEN: ['Denmark'],
	EGY: ['Egypt'],
	ENG: ['England'],
	ESP: ['Spain'],
	FIN: ['Finland'],
	FRA: ['France'],
	GBR: ['Great Britain'],
	GER: ['Germany'],
	GHA: ['Ghana'],
	GIB: ['Gibraltar'],
	HKG: ['Hong Kong'],
	IND: ['India'],
	IRL: ['Ireland'],
	ITA: ['Italy'],
	JAM: ['Jamaica'],
	JPN: ['Japan'],
	KEN: ['Kenya'],
	KOR: ['Korea', 'South Korea'],
	MAS: ['Malaysia'],
	MEX: ['Mexico'],
	NAM: ['Namibia'],
	NED: ['Netherlands', 'Nederland'],
	NZL: ['New Zealand'],
	PAK: ['Pakistan'],
	POL: ['Poland'],
	POR: ['Portugal'],
	RSA: ['South Africa'],
	SCO: ['Scotland'],
	SGP: ['Singapore'],
	SRI: ['Sri Lanka'],
	SUI: ['Switzerland'],
	SWE: ['Sweden'],
	THA: ['Thailand'],
	TTO: ['Trinidad and Tobago', 'Trinidad & Tobago'],
	UKR: ['Ukraine'],
	URU: ['Uruguay'],
	USA: ['United States', 'United States of America'],
	WAL: ['Wales'],
	ZIM: ['Zimbabwe']
};

/** Does the code stand for this country? A second side of a country adds a letter: NZLP, BELB. */
export function sameCountry(code: string, name: string | null): boolean {
	if (!name) return false;
	const upper = code.toUpperCase();
	const names = COUNTRIES[upper] ?? (upper.length === 4 ? COUNTRIES[upper.slice(0, 3)] : undefined);
	const wanted = normalizeName(name);
	return [upper, ...(names ?? [])].some((candidate) => normalizeName(candidate) === wanted);
}

/** Age group, gender and IMC grade as far as a text says them. */
export function classOf(text: string) {
	const age = /\bO\s?(\d{2})/i.exec(text);
	return {
		age: age ? Number(age[1]) : null,
		gender: /women|ladies|dames/i.test(text) ? 'w' : /\b(men|mens|heren)\b/i.test(text) ? 'm' : null,
		imc: /imc/i.test(text)
	};
}

function sameClass(assignment: Assignment, choice: MatchChoice): boolean {
	if (!choice.category) return true;
	const printed = classOf(`${assignment.competition} ${assignment.matchText}`);
	const stored = classOf(choice.category);
	return (
		(printed.age === null || stored.age === null || printed.age === stored.age) &&
		(printed.gender === null || stored.gender === null || printed.gender === stored.gender) &&
		printed.imc === stored.imc
	);
}

/** True when the match lists the two countries the other way round; null when they differ. */
export function sidesSwapped(assignment: Assignment, choice: MatchChoice): boolean | null {
	if (
		sameCountry(assignment.home, choice.homeCountry) &&
		sameCountry(assignment.away, choice.awayCountry)
	) {
		return false;
	}
	if (
		sameCountry(assignment.home, choice.awayCountry) &&
		sameCountry(assignment.away, choice.homeCountry)
	) {
		return true;
	}
	return null;
}

/** The one choice that is this assignment, or null when none or more than one could be. */
export function suggestMatch(assignment: Assignment, choices: MatchChoice[]): string | null {
	const fitting = choices.filter(
		(choice) => sidesSwapped(assignment, choice) !== null && sameClass(assignment, choice)
	);
	return fitting.length === 1 ? fitting[0].matchId : null;
}

/** '2 - 2 (3 - 1 SO)' -> [1, 1]: the score of play, without a shoot-out. */
export function scoreOf(result: string | null): [number, number] | null {
	const found = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*(\(|$)/.exec(result ?? '');
	return found ? [Number(found[1]), Number(found[2])] : null;
}
