// The verification report against a hand-computed fixture (tests/helpers/excel-fixture.ts holds the
// derivation of every number): recomputed counts, cards, averages and partner frequencies equal
// the Totaal sheets, the hard-coded AVERAGE(Nationaal!B3:B21) is a known exception whose number is
// reproduced from rows 3 to 21, a value the sheet does not have is "not found", and a changed
// database value shows both numbers.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createExcelRun } from '../../src/lib/server/import/excel/lifecycle';
import {
	verifyExcelRun,
	VERIFY_TOLERANCE,
	type MetricCheck,
	type ScopeReport
} from '../../src/lib/server/import/excel/verify';
import { RunNotFoundError, RunStateError } from '../../src/lib/server/import/runs';
import {
	EXPECTED,
	smallWorkbook,
	standardWorkbook,
	type DataSheet
} from '../helpers/excel-fixture';
import type { SheetInput } from '../helpers/xlsx';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';

let env: ExcelEnv;
beforeEach(() => {
	env = createExcelEnv();
});
afterEach(() => env.close());

function scopeOf(runId: string, scope: 'national' | 'international'): ScopeReport {
	const found = verifyExcelRun(env.ctx.db, runId).scopes.find((s) => s.scope === scope);
	if (!found) throw new Error(`no ${scope} scope in the report`);
	return found;
}

function check(scope: ScopeReport, metric: MetricCheck['metric']): MetricCheck {
	const found = scope.checks.find((c) => c.metric === metric);
	if (!found) throw new Error(`no ${metric} check`);
	return found;
}

describe('the standard workbook', () => {
	let runId: string;
	beforeEach(() => {
		runId = env.importWorkbook(standardWorkbook());
	});

	it('matches the Totaal nationaal numbers: count, cards, per-source averages', () => {
		const national = scopeOf(runId, 'national');
		const e = EXPECTED.national;
		expect(national.matches).toBe(e.matches);
		expect(national.totalsFound).toBe(true);

		expect(check(national, 'matches')).toMatchObject({ status: 'ok', sheet: 24, computed: 24 });
		expect(check(national, 'cards_green')).toMatchObject({ status: 'ok', sheet: 5, computed: 5 });
		expect(check(national, 'cards_yellow')).toMatchObject({ status: 'ok', sheet: 3, computed: 3 });
		expect(check(national, 'cards_red')).toMatchObject({ status: 'ok', sheet: 1, computed: 1 });
		for (const [metric, value] of [
			['grade_self', e.averages.self],
			['grade_partner', e.averages.partner],
			['grade_coach', e.averages.coach],
			['grade_home_team', e.averages.home_team],
			['grade_away_team', e.averages.away_team]
		] as const) {
			const found = check(national, metric);
			expect(found.status).toBe('ok');
			expect(found.computed).toBeCloseTo(value, 9);
			expect(found.sheet).toBeCloseTo(value, 9);
		}
	});

	it('ignores empty grades when it averages: Collega counts 12 matches, not 24', () => {
		const partner = check(scopeOf(runId, 'national'), 'grade_partner');
		expect(partner.computed).toBeCloseTo(92 / 12, 9);
		expect(partner.computed).not.toBeCloseTo(92 / 24, 3);
	});

	it('lists the hard-coded AVERAGE(Nationaal!B3:B21) as a known exception and reproduces its number', () => {
		const cijfer = check(scopeOf(runId, 'national'), 'cijfer');
		expect(cijfer).toMatchObject({
			status: 'known_exception',
			formula: '=AVERAGE(Nationaal!B3:B21)',
			range: 'B3:B21',
			cell: 'Totaal nationaal!C3'
		});
		// The sheet shows the mean of rows 3 to 21; the mean of all 24 rows is another number.
		expect(cijfer.sheet).toBeCloseTo(EXPECTED.national.cijferRows3to21, 9);
		expect(cijfer.reproduced).toBeCloseTo(EXPECTED.national.cijferRows3to21, 9);
		expect(cijfer.computed).toBeCloseTo(EXPECTED.national.cijfer, 9);
		expect(Math.abs(cijfer.computed! - cijfer.sheet!)).toBeGreaterThan(VERIFY_TOLERANCE);
	});

	it('matches the partner table, ignores (blank) and Eindtotaal, and notes the blank entry', () => {
		const national = scopeOf(runId, 'national');
		expect(national.partnersFound).toBe(true);
		expect(Object.fromEntries(national.partners.map((p) => [p.name, p.computed]))).toEqual(
			EXPECTED.national.partners
		);
		expect(national.partners.every((p) => p.status === 'ok' && p.sheet === p.computed)).toBe(true);
		expect(national.partners.map((p) => p.name)).not.toContain('(blank)');
		expect(national.partners.map((p) => p.name)).not.toContain('Eindtotaal');
		expect(verifyExcelRun(env.ctx.db, runId).notes).toContainEqual({
			code: 'blank_partner',
			scope: 'national',
			sheet: 0,
			value: null
		});
	});

	it('matches Totaal internationaal, and says what it has no number for', () => {
		const international = scopeOf(runId, 'international');
		const i = EXPECTED.international;
		expect(international.matches).toBe(i.matches);
		expect(check(international, 'matches')).toMatchObject({ status: 'ok', sheet: 6 });
		expect(check(international, 'cards_green')).toMatchObject({ status: 'ok', sheet: 1 });
		expect(check(international, 'cards_yellow')).toMatchObject({ status: 'ok', sheet: 1 });
		expect(check(international, 'cards_red')).toMatchObject({ status: 'ok', sheet: 0 });
		expect(check(international, 'cijfer').status).toBe('ok');
		expect(check(international, 'cijfer').computed).toBeCloseTo(i.cijfer, 9);
		// Two international rows have a Zelf grade; the Totaal sheet has no average of it.
		expect(check(international, 'grade_self')).toMatchObject({
			status: 'not_found',
			sheet: null,
			cell: null
		});
		expect(check(international, 'grade_self').computed).toBeCloseTo(7.5, 9);
		expect(Object.fromEntries(international.partners.map((p) => [p.name, p.computed]))).toEqual(
			i.partners
		);
	});

	it('lists the tournament weighting: the sheet counts every match, the tournament grade counts once', () => {
		const notes = verifyExcelRun(env.ctx.db, runId).notes;
		const weighting = notes.find((n) => n.code === 'tournament_weighting');
		// Master World Cup has one grade (7.4); the Friendlies typed 6 and 7, so they have none.
		expect(weighting).toMatchObject({ scope: 'international', value: 7.4 });
		expect(weighting!.sheet).toBeCloseTo(EXPECTED.international.cijfer, 9);
	});

	it('counts the statuses', () => {
		const report = verifyExcelRun(env.ctx.db, runId);
		expect(report.summary.known_exception).toBe(1);
		expect(report.summary.differs).toBe(0);
		expect(report.summary.not_found).toBeGreaterThan(0);
		expect(report.summary.ok).toBeGreaterThan(20);
	});

	it('shows both numbers when the database no longer agrees with the sheet', () => {
		env.t.sqlite
			.prepare(
				`UPDATE match SET cards_green = cards_green + 1
				  WHERE external_id = 'excel:national:2024-2025:5:1'`
			)
			.run();
		const green = check(scopeOf(runId, 'national'), 'cards_green');
		expect(green).toMatchObject({ status: 'differs', sheet: 5, computed: 6 });
	});

	it('does not count a match that was soft deleted since', () => {
		env.t.sqlite
			.prepare(
				`UPDATE match SET deleted_at = '2026-09-15T10:00:00.000Z'
				  WHERE external_id = 'excel:national:2024-2025:1:1'`
			)
			.run();
		const national = scopeOf(runId, 'national');
		expect(national.matches).toBe(23);
		expect(check(national, 'matches')).toMatchObject({
			status: 'differs',
			sheet: 24,
			computed: 23
		});
	});
});

describe('values that are typed, wrong or missing', () => {
	const national = (fill: (sheet: DataSheet) => void, totals: SheetInput['rows']) =>
		smallWorkbook(fill, { totals: [{ name: 'Totaal nationaal', rows: totals }] });
	const twoMatches = (sheet: DataSheet) =>
		sheet
			.season('2024/2025')
			.match({ partner: 'Anna Test', self: 8, green: 1, yellow: 0, red: 0 })
			.match({ partner: 'Anna Test', self: 6, green: 0, yellow: 0, red: 0 });

	it('finds a number typed next to its label when there is no formula', () => {
		const runId = env.importWorkbook(
			national(twoMatches, [
				[null, 'Groene kaarten', 1],
				[null, 'Zelf', 7],
				[null, 'Aantal wedstrijden', 2]
			])
		);
		const scope = scopeOf(runId, 'national');
		expect(check(scope, 'cards_green')).toMatchObject({ status: 'ok', formula: null, sheet: 1 });
		expect(check(scope, 'grade_self')).toMatchObject({ status: 'ok', sheet: 7, computed: 7 });
		expect(check(scope, 'matches')).toMatchObject({ status: 'ok', sheet: 2 });
		expect(check(scope, 'cards_yellow').status).toBe('not_found');
	});

	it('reports a value the sheet does not have as not found, not as a failure', () => {
		const runId = env.importWorkbook(national(twoMatches, [[null, 'Groene kaarten', 1]]));
		const scope = scopeOf(runId, 'national');
		expect(check(scope, 'cards_green').status).toBe('ok');
		expect(check(scope, 'cards_red')).toMatchObject({
			status: 'not_found',
			sheet: null,
			computed: 0
		});
		expect(scope.checks.some((c) => c.status === 'differs')).toBe(false);
	});

	it('has no Totaal numbers at all without Totaal sheets, and every check is not found', () => {
		const runId = env.importWorkbook(smallWorkbook(twoMatches));
		const scope = scopeOf(runId, 'national');
		expect(scope.totalsFound).toBe(false);
		expect(scope.partnersFound).toBe(false);
		expect(scope.checks.length).toBeGreaterThan(0);
		expect(scope.checks.every((c) => c.status === 'not_found')).toBe(true);
	});

	it('shows a hard-coded range as different when its number cannot be reproduced from its rows', () => {
		// The range stops at row 3 (one of two matches in rows 3 and 4) and the sheet says 5.
		const runId = env.importWorkbook(
			national(twoMatches, [[null, 'Zelf', { f: 'AVERAGE(Nationaal!C3:C3)', v: 5 }]])
		);
		const self = check(scopeOf(runId, 'national'), 'grade_self');
		expect(self).toMatchObject({
			status: 'differs',
			range: 'C3:C3',
			sheet: 5,
			reproduced: 8,
			computed: 7
		});
	});

	it('recognises a quoted sheet name and absolute references in a formula', () => {
		const runId = env.importWorkbook(
			national(twoMatches, [[null, 'Zelf', { f: "AVERAGE('Nationaal'!$C$3:$C$4)", v: 7 }]])
		);
		expect(check(scopeOf(runId, 'national'), 'grade_self')).toMatchObject({
			status: 'ok',
			range: null
		});
	});
});

describe('what a report needs', () => {
	it('refuses a run that is not applied', () => {
		const { runId, closed } = createExcelRun(env.ctx, {
			name: 'sheet.xlsx',
			bytes: standardWorkbook()
		});
		expect(closed).toBe(false);
		expect(() => verifyExcelRun(env.ctx.db, runId)).toThrow(RunStateError);
	});

	it('refuses an unknown run', () => {
		expect(() => verifyExcelRun(env.ctx.db, '01900000-0000-7000-8000-000000000000')).toThrow(
			RunNotFoundError
		);
	});
});
