import { describe, expect, it } from 'vitest';
import {
	competitionForm,
	mergeForm,
	parseFields,
	rolloverForm,
	seasonForm
} from '../../src/lib/competition-form';
import { uuidv7 } from '../../src/lib/uuid';

const season = uuidv7();

describe('competitionForm', () => {
	it('cleans the text and turns empty optional fields into null', () => {
		const parsed = parseFields(competitionForm, {
			name: '  Heren   Proefklasse ',
			season,
			scope: 'district',
			discipline: '',
			level: ' ',
			classGroup: ''
		});
		expect(parsed).toEqual({
			ok: true,
			data: {
				name: 'Heren Proefklasse',
				season,
				scope: 'district',
				discipline: null,
				level: null,
				classGroup: null
			}
		});
	});

	it('gives one code per field, and never offers a tournament', () => {
		const parsed = parseFields(competitionForm, {
			name: '',
			season: 'x',
			scope: 'international',
			discipline: 'beach',
			level: 'x'.repeat(81),
			classGroup: 'O99'
		});
		expect(parsed).toEqual({
			ok: false,
			errors: {
				name: 'required',
				season: 'choice',
				scope: 'choice',
				discipline: 'choice',
				level: 'too_long',
				classGroup: 'choice'
			}
		});
	});
});

describe('season forms', () => {
	it.each(['', '2026', '2026/2027', '2026-2028', '2027-2026'])(
		'refuses the label "%s"',
		(label) => {
			expect(parseFields(seasonForm, { label, start: '', end: '' }).ok).toBe(false);
		}
	);

	it('accepts empty dates as the default and refuses impossible ones', () => {
		expect(parseFields(seasonForm, { label: '2026-2027', start: '', end: '' })).toEqual({
			ok: true,
			data: { label: '2026-2027', start: null, end: null }
		});
		expect(parseFields(seasonForm, { label: '2026-2027', start: '2026-02-30', end: 'x' })).toEqual({
			ok: false,
			errors: { start: 'date', end: 'date' }
		});
		expect(parseFields(rolloverForm, { from: '', to: '' })).toEqual({
			ok: false,
			errors: { from: 'choice', to: 'required' }
		});
	});
});

describe('mergeForm', () => {
	it('needs two ids and the confirmed number', () => {
		const ids = { source: uuidv7(), target: uuidv7() };
		expect(parseFields(mergeForm, { ...ids, count: '12' })).toEqual({
			ok: true,
			data: { ...ids, count: 12 }
		});
		expect(parseFields(mergeForm, { ...ids, count: '' }).ok).toBe(false);
		expect(parseFields(mergeForm, { source: 'x', target: '', count: '1' }).ok).toBe(false);
	});
});
