import { describe, expect, it } from 'vitest';
import {
	checkPdf,
	formatSummary,
	formatTable,
	summarise
} from '../../src/lib/server/import/pdf/check';
import { buildFormPdf } from '../helpers/refassist-pdf';

describe('the pdf:check summary', () => {
	it('counts files, kinds, templates, matches per season and failures, without names', async () => {
		const results = [
			await checkPdf('a.pdf', buildFormPdf({ kind: 'self', template: 'T1' })),
			await checkPdf('b.pdf', buildFormPdf({ kind: 'partner', template: 'T1' })),
			await checkPdf(
				'c.pdf',
				buildFormPdf({
					kind: 'self',
					template: 'T2',
					start: '17-01-2027 14:00',
					accommodation: 'Test Hal [Hal X1]'
				})
			),
			await checkPdf('d.pdf', new TextEncoder().encode('nope'))
		];
		const summary = summarise(results);
		expect(summary).toMatchObject({
			files: 4,
			read: 3,
			failed: { not_a_pdf: 1 },
			kinds: { partner: 1, self: 2 },
			templates: { T1: 2, T2: 1 },
			matches: 2,
			matchesPerSeason: { '2026-2027': 2 },
			discipline: { indoor: 1, outdoor: 1 }
		});
		const table = formatTable(results);
		expect(table).toContain('MISLUKT: Dit is geen PDF-bestand.');
		expect(table).not.toContain('Test HC');

		const lines = formatSummary(summarise(results));
		expect(lines).toMatch(/^Bestanden: \d+\nGelezen: \d+\nMislukt: Dit is geen PDF-bestand\.: 1\n/);
		expect(lines).not.toMatch(/[{}]|not_a_pdf|home_team|outdoor/);
		expect(results[0]).not.toHaveProperty('home');
		expect(
			await checkPdf('a.pdf', buildFormPdf({ kind: 'self', template: 'T1' }), true)
		).toMatchObject({
			home: 'Test HC Alpha JO14-1'
		});
	});
});
