// What a sheet row changes on a match that already exists: a pure function of the typed row (the
// sheet now), the typed row of the last import (the base), and what the database holds. It returns
// the patch for the match columns, the grades to add or replace, the diffs for the preview and the
// flags for what was kept. The executor only carries the plan out. See compare.ts for the rule.

import { normalizeName } from '../../../names';
import { SAME_GRADE } from '../execute';
import {
	gradeAction,
	threeWay,
	type FieldAction,
	type StoredGradeData
} from './compare';
import { SHEET_GRADE_SOURCES, type ParsedGrade, type SheetGradeSource } from './grades';
import type { FieldDiff, TypedRow } from './types';

export interface FieldMode {
	/** Write the sheet value over a different one: a row the owner chose to apply, a restored match. */
	force: boolean;
	/** Only fill what is empty: a match from the feedback PDFs, where the PDF is the source of truth. */
	fillOnly: boolean;
}

/** What the database holds of the fields a sheet row can state. */
export interface HaveMatch {
	cardsGreen: number | null;
	cardsYellow: number | null;
	cardsRed: number | null;
	legacyOverallGrade: number | null;
	homeCountry: string | null;
	awayCountry: string | null;
	category: string | null;
	/** The name of the match's competition. */
	competitionName: string | null;
}

export interface GradePlan {
	source: SheetGradeSource;
	action: 'add' | 'replace';
	grade: ParsedGrade;
	/** The live grade that is replaced. */
	before: StoredGradeData | null;
}

export interface FieldPlan {
	/** Match columns to change (camelCase, as updateMatch takes them). */
	patch: Record<string, number | string | null>;
	/** The same columns as they are now, for the undo journal. */
	before: Record<string, number | string | null>;
	/** The competition to set, by name (found or created by the executor); null for no change. */
	competition: string | null;
	gradePlans: GradePlan[];
	diffs: FieldDiff[];
	/** 'kept_differs:<field>' and 'kept_blank:<field>': what the sheet says and the database keeps. */
	flags: string[];
}

export interface PlanInput {
	typed: TypedRow;
	/** The sheet at the last import, when there was one (undefined: none). */
	base: TypedRow | undefined;
	have: HaveMatch;
	/** The live grades of the match by sheet source. */
	grades: Partial<Record<SheetGradeSource, StoredGradeData>>;
	mode: FieldMode;
}

const NUMBER_EPS = 1e-9;
const sameNumber = (a: number, b: number) => Math.abs(a - b) < NUMBER_EPS;
const sameText = (a: string, b: string) => normalizeName(a) === normalizeName(b);

export function planFields(input: PlanInput): FieldPlan {
	const { typed, base, have, mode } = input;
	const plan: FieldPlan = {
		patch: {},
		before: {},
		competition: null,
		gradePlans: [],
		diffs: [],
		flags: []
	};

	const note = (action: FieldAction, field: string) => {
		if (action === 'kept_differs') plan.flags.push(`kept_differs:${field}`);
		if (action === 'kept_blank') plan.flags.push(`kept_blank:${field}`);
	};

	function scalar<T extends number | string>(
		field: string,
		column: string,
		wanted: T | null,
		baseValue: T | null | undefined,
		current: T | null,
		same: (a: T, b: T) => boolean
	): void {
		const action = threeWay<T>({
			wanted,
			base: baseValue,
			have: current,
			same,
			force: mode.force,
			fillOnly: mode.fillOnly
		});
		if (action === 'set') {
			plan.patch[column] = wanted;
			plan.before[column] = current;
			plan.diffs.push({ field, before: current, after: wanted });
		} else {
			note(action, field);
		}
	}

	scalar('cards_green', 'cardsGreen', typed.cards.green, base?.cards.green, have.cardsGreen, sameNumber);
	scalar('cards_yellow', 'cardsYellow', typed.cards.yellow, base?.cards.yellow, have.cardsYellow, sameNumber);
	scalar('cards_red', 'cardsRed', typed.cards.red, base?.cards.red, have.cardsRed, sameNumber);
	scalar('legacy', 'legacyOverallGrade', typed.legacy, base?.legacy, have.legacyOverallGrade, sameNumber);

	if (typed.international) {
		const fieldOf = (row: TypedRow | undefined, key: 'homeCountry' | 'awayCountry' | 'category') =>
			row ? (row.international?.[key] ?? null) : undefined;
		scalar('home_country', 'homeCountry', typed.international.homeCountry, fieldOf(base, 'homeCountry'), have.homeCountry, sameText);
		scalar('away_country', 'awayCountry', typed.international.awayCountry, fieldOf(base, 'awayCountry'), have.awayCountry, sameText);
		scalar('category', 'category', typed.international.category, fieldOf(base, 'category'), have.category, sameText);

		const wanted = typed.international.competition;
		const baseCompetition = base ? (base.international?.competition ?? null) : undefined;
		const action = threeWay<string>({
			wanted,
			base: baseCompetition,
			have: have.competitionName,
			same: sameText,
			force: mode.force,
			fillOnly: mode.fillOnly
		});
		if (action === 'set') {
			plan.competition = wanted;
			plan.diffs.push({ field: 'competition', before: have.competitionName, after: wanted });
		} else {
			note(action, 'competition');
		}
	}

	for (const source of SHEET_GRADE_SOURCES) {
		const wanted = typed.grades[source];
		const have_ = input.grades[source] ?? null;
		const action = gradeAction({
			wanted,
			base: base ? (base.grades[source] ?? null) : undefined,
			have: have_,
			force: mode.force,
			fillOnly: mode.fillOnly,
			tolerance: SAME_GRADE
		});
		if (action === 'set' && wanted) {
			plan.gradePlans.push({
				source,
				action: have_ ? 'replace' : 'add',
				grade: wanted,
				before: have_
			});
			plan.diffs.push({ field: `grade_${source}`, before: have_?.score10 ?? null, after: wanted.score10 });
		} else {
			note(action, `grade_${source}`);
		}
	}
	return plan;
}
