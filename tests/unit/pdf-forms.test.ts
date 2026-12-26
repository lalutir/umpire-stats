import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	expectedItems,
	gradeOf,
	gradeSourceFor,
	itemForHeading,
	kindFromTitle,
	optionsIn,
	TEMPLATES
} from '../../src/lib/server/import/pdf/forms';

const forms = readFileSync(resolve(import.meta.dirname, '../../docs/FORMS.md'), 'utf8');

describe('option texts equal the tables in docs/FORMS.md', () => {
	const t1Section = forms.split('T1 (left to right):')[1].split('T2 and T3')[0];
	const t1 = [...t1Section.matchAll(/^\| (\d) \| (.+?) \|$/gm)].map((m) => ({
		score: Number(m[1]),
		text: m[2]
	}));
	const t23Section = forms.split('T2 and T3 (grid order')[1].split('In every template')[0];
	const t23 = [...t23Section.matchAll(/^\| (\d) \| (.+?) \| (.+?) \|$/gm)].map((m) => ({
		score: Number(m[1]),
		t2: m[2],
		t3: m[3]
	}));

	it('finds the tables in the document', () => {
		expect(t1).toHaveLength(3);
		expect(t23).toHaveLength(5);
	});

	it('T1', () => {
		expect(TEMPLATES.T1.options.map(({ score, text }) => ({ score, text }))).toEqual(t1);
	});

	it('an alternative spelling is found as its own option and as nothing else', () => {
		for (const [template, definition] of Object.entries(TEMPLATES)) {
			for (const option of definition.options) {
				for (const spelling of option.alsoPrinted ?? []) {
					expect(optionsIn(spelling), spelling).toEqual([{ template, score: option.score }]);
				}
			}
		}
	});

	it('T2 and T3', () => {
		expect([...TEMPLATES.T2.options]).toEqual(
			t23.map((row) => ({ score: row.score, text: row.t2 }))
		);
		expect([...TEMPLATES.T3.options]).toEqual(
			t23.map((row) => ({ score: row.score, text: row.t3 }))
		);
	});

	it('every option text is found as itself and as nothing else', () => {
		for (const [template, definition] of Object.entries(TEMPLATES)) {
			for (const option of definition.options) {
				expect(optionsIn(option.text), `${template} ${option.score}`).toEqual([
					{ template, score: option.score }
				]);
			}
		}
	});

	it('the middle option is "as expected": 2 of 3 on T1, 3 of 5 on T2 and T3', () => {
		expect(TEMPLATES.T1.options.find((o) => o.score === 2)?.text).toMatch(
			/kan het niveau .* aan$/i
		);
		expect(TEMPLATES.T2.options.find((o) => o.score === 3)?.text).toMatch(
			/kan het niveau .* aan$/i
		);
	});
});

describe('item sets per kind (docs/FORMS.md, "Form kinds")', () => {
	it.each([
		['self', 'T1', 4],
		['self', 'T3', 4],
		['partner', 'T1', 4],
		['partner', 'T2', 4],
		['partner', 'T3', 1],
		['coach', 'T2', 5],
		['team', 'T1', 3],
		['team', 'T3', 3]
	] as const)('%s on %s has %i items', (kind, template, count) => {
		expect(expectedItems(kind, template)).toHaveLength(count);
	});

	it('the coach form adds positionering to the four items; the team form drops samenwerken', () => {
		expect(expectedItems('coach', 'T2')).toEqual([...expectedItems('self', 'T2'), 'positionering']);
		expect(expectedItems('team', 'T2')).not.toContain('samenwerken');
	});
});

describe('headings, titles and sources', () => {
	it.each([
		['WEDSTRIJDMANAGEMENT', 'wedstrijdmanagement'],
		[' toepassing  spelregels ', 'toepassing_spelregels'],
		['PERSOONLIJKHEID', 'persoonlijkheid'],
		['Samenwerken', 'samenwerken'],
		['POSITIONERING', 'positionering'],
		['ALGEHEEL BEELD', 'algeheel_beeld']
	])('maps the heading "%s"', (heading, code) => {
		expect(itemForHeading(heading)).toBe(code);
	});

	it('does not know other headings', () => {
		expect(itemForHeading('TOELICHTING')).toBeNull();
	});

	it.each([
		['Evaluatie scheidsrechter door scheidsrechter zelf', 'self'],
		['Evaluatie scheidsrechter door collega scheidsrechter', 'partner'],
		['Evaluatie Scheidsrechter door scheidsrechterscoach', 'coach'],
		['Evaluatie scheidsrechter door teambegeleiding', 'team']
	])('reads the kind from "%s"', (title, kind) => {
		expect(kindFromTitle(title)).toBe(kind);
	});

	it('does not read a kind from anything else', () => {
		expect(kindFromTitle('Factuur door teambegeleiding')).toBeNull();
		expect(kindFromTitle('Evaluatie scheidsrechter')).toBeNull();
	});

	it('maps a form to its grade source', () => {
		expect(gradeSourceFor('self', null)).toBe('self');
		expect(gradeSourceFor('partner', null)).toBe('partner');
		expect(gradeSourceFor('coach', null)).toBe('coach');
		expect(gradeSourceFor('team', 'home')).toBe('home_team');
		expect(gradeSourceFor('team', 'away')).toBe('away_team');
		expect(gradeSourceFor('team', null)).toBeNull();
	});
});

describe('grade arithmetic', () => {
	it('is the sum over items times the top score, times 10 (hand-computed in docs/FORMS.md)', () => {
		expect(gradeOf([3, 2, 3, 3], 3)).toMatchObject({ rawTotal: 11, rawMax: 12 });
		expect(gradeOf([3, 2, 3, 3], 3).score10).toBeCloseTo(9.1667, 4);
		expect(gradeOf([3, 4, 2], 5).score10).toBe(6);
		expect(gradeOf([5, 4, 4, 4, 4], 5).score10).toBeCloseTo(8.4, 10);
		expect(gradeOf([4], 5).score10).toBe(8);
	});

	it('"as expected" everywhere is 6.67 on T1 and 6.00 on T2 and T3', () => {
		expect(gradeOf([2, 2, 2, 2], 3).score10).toBeCloseTo(6.6667, 4);
		expect(gradeOf([3, 3, 3, 3], 5).score10).toBe(6);
	});
});
