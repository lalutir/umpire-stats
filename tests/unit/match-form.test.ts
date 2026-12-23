import { describe, expect, it } from 'vitest';
import {
	FEEDBACK_ITEMS,
	FEEDBACK_SOURCES,
	ITEM_SCORES,
	itemGrade
} from '../../src/lib/feedback-items';
import { nl } from '../../src/lib/i18n/nl';
import { parseGrade, parseMatchForm } from '../../src/lib/match-form';
import { expectedItems, TEMPLATES } from '../../src/lib/server/import/pdf/forms';

const BASE = { scope: 'national', date: '2026-09-12', status: 'played', discipline: '' };

function parse(fields: Record<string, string>, dateRequired = true) {
	const form = new FormData();
	for (const [key, value] of Object.entries({ ...BASE, ...fields })) form.set(key, value);
	return parseMatchForm(form, { dateRequired });
}

function data(fields: Record<string, string>) {
	const parsed = parse(fields);
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
	return parsed.data;
}

function errors(fields: Record<string, string>) {
	const parsed = parse(fields);
	return parsed.ok ? {} : parsed.errors;
}

function items(source: string, scores: number[]) {
	const codes = FEEDBACK_ITEMS[source as 'self'];
	return Object.fromEntries(
		scores.map((score, index) => [`grade.${source}.item.${codes[index]}`, String(score)])
	);
}

describe('the items of the hand-entered forms', () => {
	it('are the items of the 1 to 5 forms the PDF reader knows', () => {
		for (const source of FEEDBACK_SOURCES) {
			const kind = source === 'home_team' || source === 'away_team' ? 'team' : source;
			expect(FEEDBACK_ITEMS[source], source).toEqual(expectedItems(kind, 'T2'));
		}
	});

	it('are 4 for self and partner, 5 for the coach and 3 per team, each scored 1 to 5', () => {
		expect(FEEDBACK_SOURCES.map((source) => [source, FEEDBACK_ITEMS[source].length])).toEqual([
			['self', 4],
			['partner', 4],
			['coach', 5],
			['home_team', 3],
			['away_team', 3]
		]);
		expect([...ITEM_SCORES].sort()).toEqual([1, 2, 3, 4, 5]);
	});

	it('show the 2026/27 option texts word for word', () => {
		expect(
			ITEM_SCORES.map((score) => ({ score, text: nl.matches.options[`score${score}`] }))
		).toEqual(TEMPLATES.T3.options);
	});

	it('grade is sum / (items x 5) x 10, checked by hand', () => {
		expect(itemGrade([3, 4, 4, 5], 4)).toBe(8); // 16 / 20
		expect(itemGrade([5, 4, 4, 4, 4], 5)).toBeCloseTo(8.4, 10); // 21 / 25
		expect(itemGrade([3, 4, 2], 3)).toBe(6); // 9 / 15
		expect(itemGrade([3, 4], 3)).toBeNull();
	});
});

describe('parseGrade', () => {
	it('takes 1 to 10 with a comma or a dot', () => {
		expect(parseGrade('7,5')).toBe(7.5);
		expect(parseGrade(' 8.25 ')).toBe(8.25);
		expect(parseGrade('6,666666666666667')).toBe(6.666666666666667);
		expect(parseGrade('10')).toBe(10);
		for (const bad of ['', '0', '0,9', '10,1', '11', '-1', 'x', '7,', '1e1']) {
			expect(parseGrade(bad), bad).toBeNull();
		}
	});
});

describe('parseMatchForm', () => {
	it('needs only a scope and a date', () => {
		const result = data({});
		expect(result).toMatchObject({ partner: null, cardsGreen: null, discipline: null, grades: {} });
	});

	it('reads direct and item grades; an empty source is no grade', () => {
		const result = data({
			'grade.self.score': '7,5',
			...items('coach', [5, 4, 4, 4, 4]),
			'grade.partner.score': ''
		});
		expect(result.grades.self).toEqual({ score10: 7.5, items: null });
		expect(result.grades.coach?.score10).toBeCloseTo(8.4, 10);
		expect(result.grades.coach?.items).toMatchObject({ wedstrijdmanagement: 5, positionering: 4 });
		expect(Object.keys(result.grades)).toEqual(['self', 'coach']);
	});

	it('puts each refusal on its field', () => {
		expect(errors(items('self', [3, 4]))).toEqual({
			'grade.self.item.persoonlijkheid': 'items_partial'
		});
		expect(errors({ 'grade.self.score': '8', ...items('self', [3]) })).toEqual({
			'grade.self.score': 'grade_both'
		});
		expect(errors({ 'grade.partner.score': '11' })).toEqual({ 'grade.partner.score': 'grade' });
		expect(errors({ status: 'scheduled', 'grade.self.score': '8' })).toEqual({
			status: 'grades_not_played'
		});
		expect(errors({ date: '2026-02-30' })).toEqual({ date: 'date' });
		expect(errors({ date: '1999-12-31' })).toEqual({ date: 'date' });
		expect(errors({ date: '' })).toEqual({ date: 'date_required' });
		expect(errors({ cardsGreen: '-1', homeScore: '100' })).toEqual({
			cardsGreen: 'number',
			homeScore: 'number'
		});
		expect(errors({ partner: 'x'.repeat(121) })).toEqual({ partner: 'too_long' });
		expect(errors({ scope: '' })).toMatchObject({ scope: 'choice' });
		expect(errors({ id: 'not-a-uuid' })).toEqual({ id: 'invalid' });
		expect(errors({ scope: 'international', tournamentGrade: '7' })).toEqual({
			tournament: 'tournament_required'
		});
	});

	it('does not read per-match grades of an international match', () => {
		expect(data({ scope: 'international', 'grade.self.score': '8' }).grades).toEqual({});
	});

	it('keeps what was typed when it refuses, and accepts no date where none is required', () => {
		const refused = parse({ partner: 'Test Partner', cardsRed: 'x' });
		expect(refused.ok).toBe(false);
		expect(refused.values).toMatchObject({ partner: 'Test Partner', cardsRed: 'x' });
		expect(parse({ date: '' }, false).ok).toBe(true);
	});
});
