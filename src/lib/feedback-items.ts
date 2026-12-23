// The grade sources the owner can enter by hand and the scored items of each feedback form, for the
// match form (client and server). The same item sets as the PDF reader's 1 to 5 templates
// (src/lib/server/import/pdf/forms.ts, docs/FORMS.md); tests/unit/match-form.test.ts pins the two.
// The partner form keeps four items here: the one-item 2026/27 partner form is entered as a grade.
// Plain data with no imports.

export const FEEDBACK_SOURCES = ['self', 'partner', 'coach', 'home_team', 'away_team'] as const;
export type FeedbackSource = (typeof FEEDBACK_SOURCES)[number];

const FOUR = [
	'wedstrijdmanagement',
	'toepassing_spelregels',
	'persoonlijkheid',
	'samenwerken'
] as const;
const TEAM = FOUR.slice(0, 3);

export type FeedbackItem = (typeof FOUR)[number] | 'positionering';

export const FEEDBACK_ITEMS: Record<FeedbackSource, readonly FeedbackItem[]> = {
	self: FOUR,
	partner: FOUR,
	coach: [...FOUR, 'positionering'],
	home_team: TEAM,
	away_team: TEAM
};

/** Every item is scored from 1 to this. */
export const ITEM_TOP_SCORE = 5;

/** The answers, best first, as the forms print them. */
export const ITEM_SCORES = [5, 4, 3, 2, 1] as const;

/** sum / (items x 5) x 10, or null while not every one of the `items` scores is there. */
export function itemGrade(scores: readonly number[], items: number): number | null {
	if (items < 1 || scores.length !== items) return null;
	const total = scores.reduce((sum, score) => sum + score, 0);
	return (total / (items * ITEM_TOP_SCORE)) * 10;
}
