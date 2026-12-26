import { describe, expect, it } from 'vitest';
import {
	extractRows,
	rawCellOf,
	sourceKeyOf,
	typeRow
} from '../../src/lib/server/import/excel/sheet';
import type { RawExcelRow, RawMatchRow } from '../../src/lib/server/import/excel/types';
import { ExcelUploadError } from '../../src/lib/server/import/xlsx/errors';
import { readWorkbook } from '../../src/lib/server/import/xlsx/read';
import {
	internationalSheet,
	nationalSheet,
	smallWorkbook,
	standardWorkbook,
	workbookOf,
	standardParts,
	NATIONAL_HEADER
} from '../helpers/excel-fixture';
import { buildXlsx } from '../helpers/xlsx';

function rowsOf(bytes: Uint8Array): RawExcelRow[] {
	return extractRows(readWorkbook(bytes));
}

function matches(rows: RawExcelRow[]): RawMatchRow[] {
	return rows.filter((row): row is RawMatchRow => row.kind === 'match');
}

function refusal(fn: () => unknown): ExcelUploadError {
	try {
		fn();
	} catch (error) {
		if (error instanceof ExcelUploadError) return error;
		throw error;
	}
	throw new Error('expected the upload to be refused');
}

describe('rows of the standard fixture', () => {
	const rows = rowsOf(standardWorkbook());

	it('keeps every row: the header, season rows, 30 matches and the cells of the Totaal sheets', () => {
		const kinds = rows.reduce<Record<string, number>>((count, row) => {
			count[row.kind] = (count[row.kind] ?? 0) + 1;
			return count;
		}, {});
		expect(kinds.header).toBe(2);
		expect(kinds.season).toBe(3);
		expect(kinds.match).toBe(30);
		expect(kinds.failed).toBeUndefined();
		expect(kinds.totals).toBeGreaterThan(20);
		expect(rows.filter((row) => row.kind === 'totals').map((row) => row.sheet)).toEqual(
			expect.arrayContaining(['Totaal nationaal', 'Totaal internationaal'])
		);
	});

	it('writes the season as 2024-2025 and carries it forward to the rows below the season row', () => {
		const national = matches(rows).filter((row) => row.scope === 'national');
		expect(national.slice(0, 20).every((row) => row.season === '2024-2025')).toBe(true);
		expect(national.slice(20).every((row) => row.season === '2025-2026')).toBe(true);
		expect(national[0]).toMatchObject({ sheet: 'Nationaal', sheetRow: 3, seq: 1, n: 1 });
		expect(national[20]).toMatchObject({ sheetRow: 24, seq: 1, n: 1 });
	});

	it('gives every match an external id of the form excel:<scope>:<season>:<seq>:<n>', () => {
		const ids = matches(rows).map((row) => row.externalId);
		expect(ids[0]).toBe('excel:national:2024-2025:1:1');
		expect(ids[19]).toBe('excel:national:2024-2025:20:1');
		expect(ids[20]).toBe('excel:national:2025-2026:1:1');
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('keeps two rows with the same # as two matches, n = 1 and 2', () => {
		const international = matches(rows).filter((row) => row.scope === 'international');
		expect(international.map((row) => row.externalId)).toEqual([
			'excel:international:2025-2026:1:1',
			'excel:international:2025-2026:2:1',
			'excel:international:2025-2026:2:2',
			'excel:international:2025-2026:3:1',
			'excel:international:2025-2026:4:1',
			'excel:international:2025-2026:5:1'
		]);
	});

	it('keeps the cached value and the formula of every cell in the raw row', () => {
		const first = matches(rows)[0];
		expect(rawCellOf(first, 'self')).toEqual({ c: 'C', v: 7.5, f: '=9/1.2' });
		expect(rawCellOf(first, 'partner')).toEqual({ c: 'D', v: 8, f: null });
		expect(rawCellOf(first, 'cijfer')).toMatchObject({ c: 'B', f: '=AVERAGE(C3:G3)' });
		expect(rawCellOf(first, 'coach')).toBeNull();
		expect(first.columns).toMatchObject({ seq: 'A', cijfer: 'B', partnerName: 'L' });
	});

	it('has a source key for every row', () => {
		const keys = rows.map(sourceKeyOf);
		expect(keys).toContain('excel:national:2024-2025:1:1');
		expect(keys.every((key) => key.startsWith('excel:'))).toBe(true);
	});
});

describe('rows that cannot be imported become failed rows with a code', () => {
	it('fails a match row before any season row (no_season) and keeps its cells', () => {
		const rows = rowsOf(
			smallWorkbook((sheet) => {
				sheet.match({ seq: 1, partner: 'Anna Test', self: 8 }).season('2024/2025');
				sheet.match({ seq: 1, partner: 'Bram Voorbeeld', self: 7 });
			})
		);
		const failed = rows.filter((row) => row.kind === 'failed');
		expect(failed).toHaveLength(1);
		expect(failed[0]).toMatchObject({
			code: 'no_season',
			season: null,
			sheetRow: 2,
			scope: 'national'
		});
		expect(failed[0].cells.some((cell) => cell.v === 'Anna Test')).toBe(true);
		expect(matches(rows)).toHaveLength(1);
	});

	it('fails a season row that does not read as one season and the rows below it', () => {
		const rows = rowsOf(
			smallWorkbook((sheet) => {
				sheet.season('2024/2025').match({ partner: 'Anna Test', self: 8 });
				sheet.season('2024/2026').match({ partner: 'Bram Voorbeeld', self: 7 });
			})
		);
		expect(
			rows
				.filter((row) => row.kind === 'failed')
				.map((row) => (row.kind === 'failed' ? row.code : ''))
		).toEqual(['bad_season', 'no_season']);
		expect(matches(rows)).toHaveLength(1);
	});

	it('fails a row that is not a match, and an empty numbered row', () => {
		const rows = rowsOf(
			smallWorkbook((sheet) => {
				sheet.season('2024/2025').match({ partner: 'Anna Test', self: 8 });
				sheet.raw(['Gemiddelde', 7.5]);
				sheet.raw([2]);
				sheet.raw([2.5, null, 8, null, null, null, null, null, 0, 0, 0, 'Bram Voorbeeld']);
			})
		);
		const codes = rows.flatMap((row) => (row.kind === 'failed' ? [row.code] : []));
		expect(codes).toEqual(['not_a_match_row', 'no_content', 'bad_seq']);
	});

	it('fails a # that is not a plausible match number instead of failing later at the write', () => {
		const rows = rowsOf(
			smallWorkbook((sheet) => {
				sheet.season('2024/2025');
				sheet.match({ seq: 100_000, partner: 'Anna Test', self: 8 });
				sheet.match({ seq: 100_001, partner: 'Bram Voorbeeld', self: 7 });
				sheet.match({ seq: 1e300, partner: 'Chris Fictief', self: 6 });
			})
		);
		expect(matches(rows).map((row) => row.seq)).toEqual([100_000]);
		const codes = rows.flatMap((row) => (row.kind === 'failed' ? [row.code] : []));
		expect(codes).toEqual(['bad_seq', 'bad_seq']);
	});

	it('numbers a row without a # by its position in the season', () => {
		const rows = rowsOf(
			smallWorkbook((sheet) => {
				sheet.season('2024/2025');
				sheet.match({ partner: 'Anna Test', self: 8 });
				sheet.match({ seq: null, partner: 'Bram Voorbeeld', self: 7 });
				sheet.match({ seq: null, partner: 'Chris Fictief', self: 6 });
			})
		);
		expect(matches(rows).map((row) => [row.seq, row.n, row.externalId])).toEqual([
			[1, 1, 'excel:national:2024-2025:1:1'],
			[2, 1, 'excel:national:2024-2025:2:1'],
			[3, 1, 'excel:national:2024-2025:3:1']
		]);
	});

	it('restarts the numbering and the n counter in each season', () => {
		const rows = matches(
			rowsOf(
				smallWorkbook((sheet) => {
					sheet
						.season('2024/2025')
						.match({ partner: 'A', self: 8 })
						.match({ seq: 1, partner: 'B', self: 7 });
					sheet.season('2025/2026').match({ partner: 'C', self: 6 });
				})
			)
		);
		expect(rows.map((row) => row.externalId)).toEqual([
			'excel:national:2024-2025:1:1',
			'excel:national:2024-2025:1:2',
			'excel:national:2025-2026:1:1'
		]);
	});
});

describe('the header decides which column is which', () => {
	it('follows a column that moved', () => {
		const sheet = nationalSheet();
		sheet.rows[0] = [...NATIONAL_HEADER.slice(0, 3), 'Collega', ...NATIONAL_HEADER.slice(4)];
		// Swap Zelf and Collega: the header now says Collega is the third column, Zelf the fourth.
		sheet.rows[0] = [
			'#',
			'Cijfer',
			'Collega',
			'Zelf',
			'Scheidsrechterscoach',
			'Thuisploeg',
			'Uitploeg',
			'Statistieken',
			'Groene kaarten',
			'Gele kaarten',
			'Rode kaarten',
			'Collega2'
		];
		sheet
			.season('2024/2025')
			.match({ cijfer: null, self: 9, partnerGrade: 6, partner: 'Anna Test' });
		const rows = extractRows(
			readWorkbook(
				workbookOf({
					national: sheet,
					international: internationalSheet()
						.season('2024/2025')
						.match({ partner: 'B', self: 8, competition: 'X' }),
					totals: null
				})
			)
		);
		const [first] = matches(rows);
		expect(first.columns.self).toBe('D');
		expect(first.columns.partner).toBe('C');
		// The cell in column C holds the 9 that the test wrote as Zelf; the header says it is Collega.
		expect(typeRow(first).grades.partner?.score10).toBe(9);
		expect(typeRow(first).grades.self?.score10).toBe(6);
	});

	it('refuses the workbook and names the missing label', () => {
		const sheet = nationalSheet();
		sheet.rows[0] = NATIONAL_HEADER.filter((label) => label !== 'Collega2');
		sheet.season('2024/2025').match({ partner: 'Anna Test', self: 8 });
		const error = refusal(() =>
			rowsOf(workbookOf({ national: sheet, international: internationalSheet(), totals: null }))
		);
		expect(error.code).toBe('missing_column');
		expect(error.detail).toBe('Nationaal: Collega2');
	});

	it('needs the four international columns on the international sheet', () => {
		const international = internationalSheet();
		international.rows[0] = NATIONAL_HEADER;
		const error = refusal(() =>
			rowsOf(
				workbookOf({
					national: nationalSheet().season('2024/2025').match({ partner: 'A', self: 8 }),
					international,
					totals: null
				})
			)
		);
		expect(error).toMatchObject({ code: 'missing_column', detail: 'Internationaal: Country1' });
	});

	it('refuses a workbook without either data sheet', () => {
		const bytes = buildXlsx([{ name: 'Blad1', rows: [['x']] }]);
		expect(refusal(() => rowsOf(bytes))).toMatchObject({ code: 'missing_sheet' });
	});

	it('reads a workbook that has only one of the two data sheets', () => {
		for (const [sheet, scope] of [
			[nationalSheet(), 'national'],
			[internationalSheet(), 'international']
		] as const) {
			sheet.season('2024/2025').match({ partner: 'A', self: 8 });
			const found = matches(rowsOf(buildXlsx([sheet.toSheet()])));
			expect(found.map((row) => row.externalId)).toEqual([`excel:${scope}:2024-2025:1:1`]);
		}
	});

	it('still checks the header of the one data sheet that is there', () => {
		const sheet = internationalSheet();
		sheet.rows[0] = NATIONAL_HEADER;
		expect(refusal(() => rowsOf(buildXlsx([sheet.toSheet()])))).toMatchObject({
			code: 'missing_column',
			detail: 'Internationaal: Country1'
		});
	});

	it('refuses a workbook with no match row at all', () => {
		expect(
			refusal(() => rowsOf(smallWorkbook((sheet) => sheet.season('2024/2025'))))
		).toMatchObject({
			code: 'no_rows'
		});
	});
});

describe('typing a match row', () => {
	function typed(build: (sheet: ReturnType<typeof nationalSheet>) => void) {
		const rows = matches(rowsOf(smallWorkbook((sheet) => build(sheet.season('2024/2025')))));
		return rows.map(typeRow);
	}

	it('reads the partner, integer cards and the grades with their form data', () => {
		const [row] = typed((sheet) =>
			sheet.match({
				partner: 'Anna  Test ',
				self: '=9/1.2',
				partnerGrade: '=(3+4+4+3)/2',
				coach: '=(5+4+4+4+4)/2.5',
				home: '=7/0.9',
				away: 8,
				green: 1,
				yellow: 0,
				red: 2
			})
		);
		expect(row.partner).toBe('Anna Test');
		expect(row.cards).toEqual({ green: 1, yellow: 0, red: 2 });
		expect(row.grades.self).toMatchObject({
			score10: 7.5,
			rawTotal: 9,
			rawMax: 12,
			formVersion: 'v1_1to3'
		});
		expect(row.grades.partner).toMatchObject({
			itemScores: [3, 4, 4, 3],
			rawTotal: 14,
			rawMax: 20
		});
		expect(row.grades.coach).toMatchObject({ rawTotal: 21, rawMax: 25, formVersion: 'v2_1to5' });
		expect(row.grades.home_team).toMatchObject({ formVersion: 'v1_1to3', rawMax: 9 });
		expect(row.grades.away_team).toEqual({
			score10: 8,
			formVersion: null,
			itemScores: null,
			rawTotal: null,
			rawMax: null
		});
		expect(row.international).toBeNull();
	});

	it('gives an empty grade cell no grade, never a 0', () => {
		const [row] = typed((sheet) =>
			sheet.match({ partner: 'Anna Test', self: 8, green: 0, yellow: 0, red: 0 })
		);
		expect(Object.keys(row.grades)).toEqual(['self']);
		const [zero] = typed((sheet) =>
			sheet.match({ partner: 'Anna Test', self: 0, partnerGrade: 7, green: 0, yellow: 0, red: 0 })
		);
		expect(Object.keys(zero.grades)).toEqual(['partner']);
		expect(zero.flags).toContain('grade_out_of_range:self');
	});

	it('keeps an empty or invalid card cell as unknown with a flag, never as 0', () => {
		const [row] = typed((sheet) =>
			sheet.match({ partner: 'Anna Test', self: 8, green: 1, yellow: null, red: 'x' })
		);
		expect(row.cards).toEqual({ green: 1, yellow: null, red: null });
		expect(row.flags).toEqual(
			expect.arrayContaining(['cards_missing:yellow', 'cards_invalid:red'])
		);
		const [negative] = typed((sheet) =>
			sheet.match({ partner: 'Anna Test', self: 8, green: -1, yellow: 1.5, red: 99 })
		);
		expect(negative.cards).toEqual({ green: null, yellow: null, red: null });
	});

	it('does not take (blank) for a partner', () => {
		const [row] = typed((sheet) =>
			sheet.match({ partner: '(blank)', self: 8, green: 0, yellow: 0, red: 0 })
		);
		expect(row.partner).toBeNull();
		const [empty] = typed((sheet) =>
			sheet.match({ partner: null, self: 8, green: 0, yellow: 0, red: 0 })
		);
		expect(empty.partner).toBeNull();
	});

	it('keeps the sheet Cijfer, a formula or a typed number, and flags a typed one the grades do not give', () => {
		const rows = typed((sheet) => {
			sheet.match({ partner: 'A', self: 8, partnerGrade: 6, green: 0, yellow: 0, red: 0 }); // =AVERAGE -> 7
			sheet.match({
				partner: 'B',
				cijfer: 7,
				self: 8,
				partnerGrade: 6,
				green: 0,
				yellow: 0,
				red: 0
			}); // typed, reproduces
			sheet.match({
				partner: 'C',
				cijfer: 9,
				self: 8,
				partnerGrade: 6,
				green: 0,
				yellow: 0,
				red: 0
			}); // typed, does not
			sheet.match({ partner: 'D', cijfer: 9, green: 0, yellow: 0, red: 0, self: null }); // typed, no grades to compare
		});
		expect(rows.map((row) => [row.legacy, row.legacyTyped])).toEqual([
			[7, false],
			[7, true],
			[9, true],
			[9, true]
		]);
		expect(rows[0].flags).not.toContain('cijfer_not_reproducible');
		expect(rows[1].flags).not.toContain('cijfer_not_reproducible');
		expect(rows[2].flags).toContain('cijfer_not_reproducible');
		expect(rows[3].flags).not.toContain('cijfer_not_reproducible');
	});

	it('reads the international fields and trims the countries', () => {
		const rows = matches(
			rowsOf(
				smallWorkbook((sheet) => sheet.season('2025/2026').match({ partner: 'X', self: 8 }), {
					international: (sheet) =>
						sheet.season('2025/2026').match({
							partner: 'Anna Test',
							cijfer: 7.4,
							country1: 'Canada ',
							country2: '  Spain',
							competition: 'Master World Cup ',
							category: 'Mens O50',
							green: 0,
							yellow: 0,
							red: 0
						})
				})
			)
		).filter((row) => row.scope === 'international');
		const row = typeRow(rows[0]);
		expect(row.international).toEqual({
			homeCountry: 'Canada',
			awayCountry: 'Spain',
			competition: 'Master World Cup',
			category: 'Mens O50'
		});
		expect(row.legacy).toBe(7.4);
		// The international Cijfer is the tournament grade, so it is not compared with the grades.
		expect(row.flags).not.toContain('cijfer_not_reproducible');
	});

	it('types the standard fixture without a single flag', () => {
		const flagged = matches(rowsOf(standardWorkbook()))
			.map(typeRow)
			.filter((row) => row.flags.length > 0);
		expect(flagged).toEqual([]);
	});
});

describe('typing works from the raw row alone', () => {
	it('survives a round trip through JSON, as it does in import_row.raw_json', () => {
		const [first] = matches(rowsOf(standardWorkbook()));
		const again = JSON.parse(JSON.stringify(first)) as RawMatchRow;
		expect(typeRow(again)).toEqual(typeRow(first));
	});

	it('reads the parts of the fixture the same way for a re-saved copy (inline strings, rich text)', () => {
		const plain = matches(rowsOf(standardWorkbook())).map(typeRow);
		for (const options of [{ inlineStrings: true }, { richText: true }, { prefix: 'x' }]) {
			const copy = matches(extractRows(readWorkbook(workbookOf(standardParts(), options)))).map(
				typeRow
			);
			expect(copy).toEqual(plain);
		}
	});
});
