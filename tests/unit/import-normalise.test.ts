import { describe, expect, it } from 'vitest';
import { parseItems } from '../../src/lib/server/import/pdf/parse';
import {
	disciplineFromBracket,
	externalIdFor,
	normaliseForm
} from '../../src/lib/server/import/pdf/normalise';
import { buildFormPdf, type FormOptions } from '../helpers/refassist-pdf';
import { extractTextItems } from '../../src/lib/server/import/pdf/extract';

async function normalised(options: Partial<FormOptions> = {}) {
	const bytes = buildFormPdf({ kind: 'self', template: 'T2', ...options });
	const result = parseItems((await extractTextItems(bytes)).items);
	if (!result.ok) throw new Error(`parse failed: ${result.error.code}`);
	return normaliseForm(result.form);
}

describe('disciplineFromBracket (docs/FORMS.md, "Discipline")', () => {
	it.each([
		['Hal X1', 'indoor'],
		['Hal X2', 'indoor'],
		['hal 3', 'indoor'],
		['veld 3', 'outdoor'],
		['Veld 2', 'outdoor'],
		['FLE Veld (1)', 'outdoor'],
		['Test sponsor - Veld 2', 'outdoor'],
		['Test sponsorveld', 'outdoor'],
		['veld 1', 'outdoor']
	])('%s is %s', (bracket, discipline) => {
		expect(disciplineFromBracket(bracket)).toBe(discipline);
	});

	it.each([['Centercourt'], ['Halfway'], [''], [null]])('%s leaves it open', (bracket) => {
		expect(disciplineFromBracket(bracket)).toBeNull();
	});
});

describe('normaliseForm', () => {
	it('turns the printed header into instants, a local date, a season and a venue', async () => {
		const n = await normalised({
			start: '13-09-2026 10:30',
			submitted: '14-09-2026 09:05',
			address: 'Testlaan 1 - 1234 AB Testdorp',
			accommodation: 'Test Sportpark [veld 2]'
		});
		expect(n.match).toMatchObject({
			kickoffAt: '2026-09-13T08:30:00.000Z',
			matchDate: '2026-09-13',
			seasonLabel: '2026-2027',
			venueName: 'Test Sportpark',
			city: 'Testdorp',
			hallOrPitch: 'veld 2',
			discipline: 'outdoor',
			homeScore: 2,
			awayScore: 1
		});
		expect(n.grade.submittedAt).toBe('2026-09-14T07:05:00.000Z');
	});

	it('uses the winter offset and the right season for a January match', async () => {
		const n = await normalised({ start: '17-01-2027 14:00' });
		expect(n.match).toMatchObject({
			kickoffAt: '2027-01-17T13:00:00.000Z',
			matchDate: '2027-01-17',
			seasonLabel: '2026-2027'
		});
	});

	it('keeps a late kick-off on its local date', async () => {
		const n = await normalised({ start: '13-12-2026 00:30' });
		expect(n.match.kickoffAt).toBe('2026-12-12T23:30:00.000Z');
		expect(n.match.matchDate).toBe('2026-12-13');
	});

	it('reads a result with a second pair as the first pair plus a warning', async () => {
		const n = await normalised({ result: '1-1 (3-2)' });
		expect(n.match).toMatchObject({ homeScore: 1, awayScore: 1 });
		expect(n.warnings).toContain('result_shootout');
	});

	it('leaves scores empty without a result and warns for an odd one', async () => {
		expect((await normalised({ result: null })).match).toMatchObject({
			homeScore: null,
			awayScore: null
		});
		expect((await normalised({ result: 'gestaakt' })).warnings).toContain('result_unreadable');
	});

	it('flags an unknown discipline instead of guessing', async () => {
		const n = await normalised({ accommodation: 'Test Stadion [Centercourt]' });
		expect(n.match.discipline).toBeNull();
		expect(n.warnings).toContain('discipline_unknown');
	});

	it('gives every form of one match the same key', async () => {
		const self = await normalised({ kind: 'self' });
		const team = await normalised({ kind: 'team', side: 'away', scores: [3, 3, 3] });
		expect(self.match.key).toBe(team.match.key);
		expect(self.match.externalId).toBe(team.match.externalId);
		expect(team.grade.source).toBe('away_team');
	});

	it('ignores case, accents and spacing in the team names for the key', () => {
		expect(externalIdFor('2026-09-13T08:30:00.000Z', 'Test HC  Zoë', 'Test Beta')).toBe(
			externalIdFor('2026-09-13T08:30:00.000Z', 'test hc zoe', 'TEST BETA')
		);
		expect(externalIdFor('2026-09-13T08:30:00.000Z', 'A', 'B')).not.toBe(
			externalIdFor('2026-09-13T08:30:00.000Z', 'B', 'A')
		);
	});

	it('picks the two umpires and the coach from the people block', async () => {
		const n = await normalised({
			people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' }
		});
		expect(n.umpires).toEqual(['Test Partner', 'Test Umpire']);
		expect(n.coachName).toBe('Test Coach');
		const unpublished = await normalised({
			people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: null }
		});
		expect(unpublished.coachName).toBeNull();
	});
});
