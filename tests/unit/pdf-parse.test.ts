import { describe, expect, it } from 'vitest';
import { parsePdf, type ParsedForm } from '../../src/lib/server/import/pdf/parse';
import { buildPdf } from '../helpers/pdf';
import { buildFormPdf, FORM_DEFAULTS, LONG_NAME, type FormOptions } from '../helpers/refassist-pdf';

// The parser reads synthetic PDFs built in code (tests/helpers/refassist-pdf.ts). Expected grades
// are the hand-computed examples of docs/FORMS.md, not recomputed from the code under test.

async function read(options: FormOptions): Promise<ParsedForm> {
	const result = await parsePdf(buildFormPdf(options));
	if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
	return result.form;
}

async function fail(options: FormOptions) {
	const result = await parsePdf(buildFormPdf(options));
	if (result.ok) throw new Error('expected the form to be rejected');
	return result.error;
}

describe('selected option, item scores and the 10-scale grade', () => {
	it('T1 self form 3,2,3,3 is 11 of 12, grade 9.17', async () => {
		const form = await read({ kind: 'self', template: 'T1', scores: [3, 2, 3, 3] });
		expect(form).toMatchObject({
			kind: 'self',
			template: 'T1',
			formVersion: 'v1_1to3',
			scaleMax: 3,
			rawTotal: 11,
			rawMax: 12
		});
		expect(form.items.map((i) => i.score)).toEqual([3, 2, 3, 3]);
		expect(form.score10).toBeCloseTo(9.1667, 4);
	});

	it('T2 team form 3,4,2 is 9 of 15, grade 6.00', async () => {
		const form = await read({ kind: 'team', template: 'T2', side: 'home', scores: [3, 4, 2] });
		expect(form).toMatchObject({
			kind: 'team',
			template: 'T2',
			formVersion: 'v2_1to5',
			rawTotal: 9,
			rawMax: 15
		});
		expect(form.score10).toBe(6);
	});

	it('T2 coach form 5,4,4,4,4 is 21 of 25, grade 8.40', async () => {
		const form = await read({ kind: 'coach', template: 'T2', scores: [5, 4, 4, 4, 4] });
		expect(form.items.map((i) => i.code)).toEqual([
			'wedstrijdmanagement',
			'toepassing_spelregels',
			'persoonlijkheid',
			'samenwerken',
			'positionering'
		]);
		expect(form).toMatchObject({ rawTotal: 21, rawMax: 25 });
		expect(form.score10).toBeCloseTo(8.4, 10);
	});

	it('T3 partner form is one item "algeheel beeld": 4 of 5, grade 8.00', async () => {
		const form = await read({ kind: 'partner', template: 'T3', scores: [4] });
		expect(form.items).toEqual([{ code: 'algeheel_beeld', score: 4 }]);
		expect(form).toMatchObject({ template: 'T3', formVersion: 'v2_1to5', rawTotal: 4, rawMax: 5 });
		expect(form.score10).toBe(8);
	});

	it.each([
		['self', 'T1', [1, 1, 1, 1], 3.3333],
		['self', 'T2', [1, 1, 1, 1], 2],
		['partner', 'T1', [3, 3, 3, 3], 10],
		['partner', 'T2', [5, 5, 5, 5], 10],
		['coach', 'T1', [2, 2, 2, 2, 2], 6.6667],
		['coach', 'T3', [3, 3, 3, 3, 3], 6],
		['team', 'T1', [3, 1, 2], 6.6667],
		['team', 'T3', [5, 5, 5], 10],
		['self', 'T3', [2, 3, 4, 5], 7.0]
	] as const)('%s %s %j gives %f', async (kind, template, scores, grade) => {
		const form = await read({ kind, template, scores: [...scores] });
		expect(form.items.map((i) => i.score)).toEqual(scores);
		expect(form.score10).toBeCloseTo(grade, 3);
	});

	it.each([
		'Presteer beter dan het niveau van de wedstrijd',
		'Presteert beter dan het niveau van de wedstrijd'
	])('reads the T1 top option spelled "%s"', async (topOptionText) => {
		const form = await read({ kind: 'self', template: 'T1', scores: [3, 2, 3, 3], topOptionText });
		expect(form.items.map((i) => i.score)).toEqual([3, 2, 3, 3]);
		expect(form.template).toBe('T1');
	});

	it('every option of every template is read back as the score it was printed for', async () => {
		for (const [template, top] of [
			['T1', 3],
			['T2', 5],
			['T3', 5]
		] as const) {
			for (let score = 1; score <= top; score += 1) {
				const form = await read({ kind: 'team', template, scores: [score, top, 1] });
				expect(
					form.items.map((i) => i.score),
					`${template} ${score}`
				).toEqual([score, top, 1]);
			}
		}
	});

	it('gives the same result when the PDF writer puts every word in its own text item', async () => {
		const options: FormOptions = {
			kind: 'coach',
			template: 'T2',
			scores: [5, 4, 3, 2, 1],
			note: 'Goed gefloten.'
		};
		const byLine = await read(options);
		const byWord = await read({ ...options, granularity: 'word' });
		expect(byWord).toEqual(byLine);
	});
});

describe('header', () => {
	it('reads the match block, the first row and the people block', async () => {
		const form = await read({
			kind: 'self',
			template: 'T2',
			people: { umpire1: 'Test Collega One', umpire2: 'Test Umpire', coach: 'Test Coach Three' }
		});
		expect(form.author).toEqual({ name: 'Test Umpire', role: 'Scheidsrechter-2', side: null });
		expect(form.subjectName).toBe('Test Umpire');
		expect(form.submittedAtLocal).toBe(FORM_DEFAULTS.submitted);
		expect(form.match).toEqual({
			home: FORM_DEFAULTS.home,
			away: FORM_DEFAULTS.away,
			startLocal: FORM_DEFAULTS.start,
			address: FORM_DEFAULTS.address,
			klasse: FORM_DEFAULTS.klasse,
			poule: 'A',
			accommodation: FORM_DEFAULTS.accommodation,
			result: '2-1'
		});
		expect(form.people).toEqual([
			{ role: 'Scheidsrechter 1', name: 'Test Collega One' },
			{ role: 'Scheidsrechter 2', name: 'Test Umpire' },
			{ role: 'Scheidscoach', name: 'Test Coach Three' }
		]);
	});

	it('reads "Niet gepubliceerd" as no name, and extra rows of the people block', async () => {
		const form = await read({
			kind: 'partner',
			template: 'T1',
			people: {
				umpire1: 'Test Collega One',
				umpire2: 'Test Umpire',
				coach: null,
				extra: [
					{ role: 'Waarnemer', name: null },
					{ role: 'Bondgedelegeerde 1', name: 'Test Delegate' }
				]
			}
		});
		expect(form.people).toEqual([
			{ role: 'Scheidsrechter 1', name: 'Test Collega One' },
			{ role: 'Scheidsrechter 2', name: 'Test Umpire' },
			{ role: 'Scheidscoach', name: null },
			{ role: 'Waarnemer', name: null },
			{ role: 'Bondgedelegeerde 1', name: 'Test Delegate' }
		]);
	});

	it('assigns wrapped values by position: a long author name and a long address', async () => {
		const form = await read({
			kind: 'partner',
			template: 'T2',
			author: LONG_NAME,
			address: 'Teststraat 123 bis, Industrieterrein Noord - 1234 AB Testdorp aan de Testrivier',
			accommodation: 'Het Grote Testcomplex voor Hockey en Meer [Hal X2]'
		});
		expect(form.author.name).toBe(LONG_NAME);
		expect(form.author.role).toBe('Scheidsrechter-1');
		expect(form.match.address).toBe(
			'Teststraat 123 bis, Industrieterrein Noord - 1234 AB Testdorp aan de Testrivier'
		);
		expect(form.match.accommodation).toBe('Het Grote Testcomplex voor Hockey en Meer [Hal X2]');
		// the values below the wrapped ones are still the right ones
		expect(form.match.klasse).toBe(FORM_DEFAULTS.klasse);
		expect(form.match.result).toBe('2-1');
		expect(form.subjectName).toBe('Test Umpire');
	});

	it('has no "Doorgestuurd op" on the oldest forms', async () => {
		const form = await read({ kind: 'self', template: 'T1', submitted: null });
		expect(form.submittedAtLocal).toBeNull();
		expect(form.subjectName).toBe('Test Umpire');
	});

	it('reads which team filled a team form in, and keeps the result of a shoot-out as printed', async () => {
		const home = await read({ kind: 'team', template: 'T2', side: 'home' });
		const away = await read({ kind: 'team', template: 'T2', side: 'away', result: '1-1 (3-2)' });
		expect(home.author).toEqual({ name: null, role: null, side: 'home' });
		expect(away.author).toEqual({ name: null, role: null, side: 'away' });
		expect(away.match.result).toBe('1-1 (3-2)');
	});

	it('reads the winter team variant: no people block, the match block printed twice', async () => {
		const form = await read({ kind: 'team', template: 'T2', side: 'away', people: null });
		expect(form.people).toEqual([]);
		expect(form.match.home).toBe(FORM_DEFAULTS.home);
		expect(form.match.away).toBe(FORM_DEFAULTS.away);
		expect(form.match.result).toBe('2-1');
	});

	it('keeps accents of the text layer', async () => {
		const form = await read({ kind: 'self', template: 'T2', home: 'Zoë HC D1', away: 'Pinoké D2' });
		expect(form.match.home).toBe('Zoë HC D1');
		expect(form.match.away).toBe('Pinoké D2');
	});

	it('works with the middle header column missing and a missing result', async () => {
		const form = await read({ kind: 'coach', template: 'T1', submitted: null, result: null });
		expect(form.match.result).toBeNull();
		expect(form.match.klasse).toBe(FORM_DEFAULTS.klasse);
	});
});

describe('free text', () => {
	it('keeps the text of the form, in paragraphs, without the heading', async () => {
		const note = 'Sterke wedstrijd.\nTip: let op de positionering bij de cirkel.';
		const form = await read({ kind: 'coach', template: 'T2', note });
		expect(form.note).toBe(note);
	});

	it('keeps typographic characters', async () => {
		const form = await read({
			kind: 'team',
			template: 'T2',
			side: 'home',
			note: 'Een fijne wedstrijd’ – top.'
		});
		expect(form.note).toBe('Een fijne wedstrijd’ – top.');
	});

	it('is null when there is none', async () => {
		expect((await read({ kind: 'self', template: 'T2' })).note).toBeNull();
	});

	it('runs over a second page', async () => {
		const note = Array.from({ length: 70 }, (_, i) => `Opmerking nummer ${i + 1}.`).join('\n');
		const form = await read({ kind: 'coach', template: 'T2', note });
		expect(form.note).toBe(note);
	});

	it('leaves the unscored contact questions of old team forms out', async () => {
		const form = await read({
			kind: 'team',
			template: 'T1',
			side: 'home',
			note: 'Prima.',
			contactQuestions: true
		});
		expect(form.note).toBe('Prima.');
	});
});

describe('forms that are not accepted', () => {
	it('rejects a form with an item that has no selected option', async () => {
		const error = await fail({ kind: 'self', template: 'T2', unanswered: 'samenwerken' });
		expect(error.code).toBe('option_missing');
	});

	it('rejects a form with two selected options for one item', async () => {
		const error = await fail({ kind: 'self', template: 'T2', doubleAnswered: 'persoonlijkheid' });
		expect(error.code).toBe('option_ambiguous');
	});

	it('rejects a title that is not one of the four kinds', async () => {
		const error = await fail({ kind: 'self', template: 'T2', titleLine2: 'door een toeschouwer' });
		expect(error.code).toBe('unknown_form');
	});

	it('rejects a form that is missing the start date', async () => {
		const error = await fail({ kind: 'self', template: 'T2', start: '' });
		expect(error.code).toBe('missing_field');
	});

	it('rejects an impossible start date', async () => {
		const error = await fail({ kind: 'self', template: 'T2', start: '31-02-2026 10:00' });
		expect(error.code).toBe('invalid_date');
	});

	it('rejects bytes that are not a PDF', async () => {
		const result = await parsePdf(Buffer.from('this is not a pdf'));
		expect(result).toMatchObject({ ok: false, error: { code: 'not_a_pdf' } });
	});

	it('rejects a PDF without any text (a scan)', async () => {
		const result = await parsePdf(buildPdf([{ texts: [] }]));
		expect(result).toMatchObject({ ok: false, error: { code: 'no_text' } });
	});

	it('rejects a PDF that is damaged', async () => {
		const result = await parsePdf(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Broken'));
		expect(result.ok).toBe(false);
	});

	it('rejects a PDF with text that is not a feedback form', async () => {
		const result = await parsePdf(
			buildPdf([{ texts: [{ x: 30, y: 50, text: 'Factuur 2026-001', bold: true }] }])
		);
		expect(result).toMatchObject({ ok: false, error: { code: 'unknown_form' } });
	});

	it('rejects a PDF with more pages than any form has', async () => {
		const pages = Array.from({ length: 8 }, () => ({ texts: [{ x: 30, y: 50, text: 'x' }] }));
		const result = await parsePdf(buildPdf(pages));
		expect(result).toMatchObject({ ok: false, error: { code: 'too_many_pages' } });
	});
});
