import { describe, expect, it } from 'vitest';
import { parseReport, ReportUploadError } from '../../src/lib/server/import/report/parse';
import { buildPdf } from '../helpers/pdf';
import { buildReportPdf, NOTE_TEXT, REPORT_ROWS } from '../helpers/report-pdf';

const read = (bytes: Buffer) => parseReport(new Uint8Array(bytes));

describe('parseReport', () => {
	it('reads the header, the mark and the written feedback', async () => {
		const report = await read(buildReportPdf());
		expect(report).toMatchObject({
			event: '2019 WC Testville',
			location: 'Testville, NED',
			dates: '18 Jul - 4 Aug 2019',
			enteredBy: 'DEVRIES Sam',
			mark: '65'
		});
		// wrapped lines are one sentence, a broken word is whole again, a paragraph stays
		expect(report.notes).toBe(NOTE_TEXT);
	});

	it('reads every assignment with its role, date, time and result', async () => {
		const { assignments } = await read(buildReportPdf());
		expect(assignments).toHaveLength(REPORT_ROWS.length);
		expect(assignments[0]).toEqual({
			competition: 'O50 Womens',
			matchText: 'GER v FRA (W50)',
			home: 'GER',
			away: 'FRA',
			date: '2019-07-19',
			time: '10:20',
			result: '4 - 1',
			role: 'U1'
		});
		expect(assignments[1].role).toBe('RU');
		// 'CAN IMC' is the team CAN, and a shoot-out stays in the result
		expect(assignments[2]).toMatchObject({ home: 'NZLP', away: 'CAN' });
		expect(assignments[4].result).toBe('2 - 2 (3 - 1 SO)');
	});

	it('accepts a match without a result and a report without feedback', async () => {
		const report = await read(
			buildReportPdf({ notes: [], rows: [{ ...REPORT_ROWS[0], result: undefined }] })
		);
		expect(report.notes).toBe('');
		expect(report.assignments[0].result).toBeNull();
	});

	it('keeps a row whose teams cannot be read, without teams', async () => {
		const report = await read(buildReportPdf({ rows: [{ ...REPORT_ROWS[0], match: 'Final' }] }));
		expect(report.assignments[0]).toMatchObject({ matchText: 'Final', home: '', away: '' });
	});

	it('splits a role off a result that runs into its column', async () => {
		const result = '2 - 2 (12 - 13 SO)';
		const report = await read(buildReportPdf({ rows: [{ ...REPORT_ROWS[0], result }] }));
		expect(report.assignments[0]).toMatchObject({ result, role: 'U1' });
	});

	it('leaves out a row whose date does not exist', async () => {
		const report = await read(
			buildReportPdf({ rows: [{ ...REPORT_ROWS[0], when: '2019-02-30 12:00' }, REPORT_ROWS[2]] })
		);
		expect(report.assignments.map((one) => one.date)).toEqual(['2019-07-24']);
	});

	it.each([
		['another PDF', buildPdf([{ texts: [{ x: 40, y: 40, text: 'Invoice' }] }]), 'not_a_report'],
		['a report without matches', buildReportPdf({ rows: [] }), 'not_a_report'],
		['a file that is no PDF', Buffer.from('hello'), 'not_a_pdf'],
		['a broken PDF', Buffer.from('%PDF-1.4\nnonsense'), 'unreadable']
	])('refuses %s', async (_what, bytes, code) => {
		await expect(read(bytes)).rejects.toThrow(new ReportUploadError(code as 'unreadable'));
	});
});
