// What a RefAssist feedback form looks like, as data: the four kinds, the item set of each, the
// three templates with their option texts, and the grade arithmetic. Source of truth is
// docs/FORMS.md (verified there on 258 real forms); this module only encodes it. Pure, no imports
// besides the compact() text key.

import type { FormVersion, GradeSource } from '../../../enums';
import { compact } from './layout';

export const FORM_KINDS = ['self', 'partner', 'coach', 'team'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

export const TEMPLATE_IDS = ['T1', 'T2', 'T3'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export const ITEM_CODES = [
	'wedstrijdmanagement',
	'toepassing_spelregels',
	'persoonlijkheid',
	'samenwerken',
	'positionering',
	'algeheel_beeld'
] as const;
export type ItemCode = (typeof ITEM_CODES)[number];

/** Printed heading texts of an item ("BEOORDELING <ITEM>"), as compact() keys. */
const ITEM_HEADINGS: Record<ItemCode, readonly string[]> = {
	wedstrijdmanagement: ['wedstrijdmanagement'],
	toepassing_spelregels: ['toepassingspelregels', 'toepassingvanspelregels', 'toepassingvandespelregels'],
	persoonlijkheid: ['persoonlijkheid'],
	samenwerken: ['samenwerken'],
	positionering: ['positionering'],
	algeheel_beeld: ['algeheelbeeld', 'algemeenbeeld']
};

/** The item for the text after "BEOORDELING", or null when it is not a known item. */
export function itemForHeading(headingRest: string): ItemCode | null {
	const key = compact(headingRest);
	for (const code of ITEM_CODES) {
		if (ITEM_HEADINGS[code].includes(key)) return code;
	}
	return null;
}

const FOUR_ITEMS: readonly ItemCode[] = [
	'wedstrijdmanagement',
	'toepassing_spelregels',
	'persoonlijkheid',
	'samenwerken'
];

/** The items a form of this kind and template must have, in form order. */
export function expectedItems(kind: FormKind, template: TemplateId): readonly ItemCode[] {
	switch (kind) {
		case 'self':
			return FOUR_ITEMS;
		case 'partner':
			// The 2026/27 partner form is one overall score (docs/FORMS.md).
			return template === 'T3' ? ['algeheel_beeld'] : FOUR_ITEMS;
		case 'coach':
			return [...FOUR_ITEMS, 'positionering'];
		case 'team':
			return FOUR_ITEMS.slice(0, 3);
	}
}

interface Option {
	score: number;
	text: string;
	/** Other ways a form may print the same option. */
	alsoPrinted?: readonly string[];
}

export const TEMPLATES: Record<
	TemplateId,
	{ scaleMax: 3 | 5; formVersion: FormVersion; options: readonly Option[] }
> = {
	T1: {
		scaleMax: 3,
		formVersion: 'v1_1to3',
		options: [
			{
				score: 3,
				text: 'Presteer(t) beter dan het niveau van de wedstrijd',
				// "(t)" covers the first and third person; a self form may print only its own.
				alsoPrinted: ['Presteer beter dan het niveau van de wedstrijd']
			},
			{ score: 2, text: 'Kan het niveau van de wedstrijd aan' },
			{ score: 1, text: 'Kan het niveau van de wedstrijd (nog) niet aan' }
		]
	},
	T2: {
		scaleMax: 5,
		formVersion: 'v2_1to5',
		options: [
			{
				score: 5,
				text: 'Scheidsrechter levert tijdens deze wedstrijd een zeer goede prestatie op alle fronten'
			},
			{
				score: 4,
				text: 'Scheidsrechter liet een stabiele prestatie zien, overwegend boven het niveau van deze wedstrijd'
			},
			{ score: 3, text: 'Scheidsrechter kan het niveau van deze wedstrijd aan' },
			{
				score: 2,
				text: 'Scheidsrechter liet een wisselende prestatie zien, overwegend onder het niveau van deze wedstrijd'
			},
			{ score: 1, text: 'Scheidsrechter kan het niveau van deze wedstrijd (nog) niet aan' }
		]
	},
	T3: {
		scaleMax: 5,
		formVersion: 'v2_1to5',
		options: [
			{
				score: 5,
				text: 'Scheidsrechter laat in de wedstrijd zien aantoonbaar een hoger niveau aan te kunnen dan deze klasse'
			},
			{
				score: 4,
				text: 'Scheidsrechter laat in deze wedstrijd op onderdelen meer zien dan deze klasse vraagt'
			},
			{
				score: 3,
				text: 'Scheidsrechter presteert in deze wedstrijd conform de verwachting voor deze klasse'
			},
			{
				score: 2,
				text: 'Scheidsrechter laat in deze wedstrijd op onderdelen deels zien wat deze klasse vraagt'
			},
			{
				score: 1,
				text: 'Scheidsrechter laat in deze wedstrijd zien deze klasse (op dit moment) niet aan te kunnen'
			}
		]
	}
};

export interface OptionMatch {
	template: TemplateId;
	score: number;
}

const COMPACT_OPTIONS = TEMPLATE_IDS.flatMap((template) =>
	TEMPLATES[template].options.map((option) => ({
		template,
		score: option.score,
		keys: [option.text, ...(option.alsoPrinted ?? [])].map(compact)
	}))
);

/** Every option (any template) whose text the given bold text contains. */
export function optionsIn(boldText: string): OptionMatch[] {
	const bold = compact(boldText);
	return COMPACT_OPTIONS.filter((option) => option.keys.some((key) => bold.includes(key))).map(
		({ template, score }) => ({ template, score })
	);
}

/** Which kind of form the title lines say it is, or null for anything else. */
export function kindFromTitle(titleText: string): FormKind | null {
	const key = compact(titleText);
	if (!key.includes('evaluatiescheidsrechter')) return null;
	if (key.includes('doorscheidsrechterscoach') || key.includes('doorscheidsrechtercoach')) {
		return 'coach';
	}
	if (key.includes('doorcollegascheidsrechter')) return 'partner';
	if (key.includes('doorscheidsrechterzelf')) return 'self';
	if (key.includes('doorteambegeleiding')) return 'team';
	return null;
}

/** match_grade.source for a form: a team form is the home or the away team's. */
export function gradeSourceFor(kind: FormKind, side: 'home' | 'away' | null): GradeSource | null {
	if (kind === 'team') return side === 'home' ? 'home_team' : side === 'away' ? 'away_team' : null;
	return kind;
}

/** Sum of the item scores, the most the form allows, and the grade on the 10 scale (full precision). */
export function gradeOf(
	scores: readonly number[],
	scaleMax: number
): { rawTotal: number; rawMax: number; score10: number } {
	const rawTotal = scores.reduce((sum, score) => sum + score, 0);
	const rawMax = scores.length * scaleMax;
	return { rawTotal, rawMax, score10: (rawTotal / rawMax) * 10 };
}
