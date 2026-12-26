// A synthetic tournament performance report with the layout the importer reads: the label and value
// header, the marks next to a "Notes" column and the "Match Assignments" table. Every name is
// fictional.

import { buildPdf, type PdfText } from './pdf';

export interface ReportRowSpec {
	competition: string;
	match: string;
	/** 'YYYY-MM-DD HH:MM'. */
	when: string;
	result?: string;
	role: string;
}

export interface ReportSpec {
	event?: string;
	location?: string;
	enteredBy?: string;
	mark?: string;
	/** Lines of the notes column; '' starts a new paragraph. */
	notes?: string[];
	rows?: ReportRowSpec[];
}

export const REPORT_ROWS: ReportRowSpec[] = [
	{
		competition: 'O50 Womens',
		match: 'GER v FRA (W50)',
		when: '2019-07-19 10:20',
		result: '4 - 1',
		role: 'U1'
	},
	{
		competition: 'O50 Mens',
		match: 'BELB v ITAB (MIMC50 B)',
		when: '2019-07-19 14:05',
		result: '0 - 2',
		role: 'RU'
	},
	{
		competition: 'O50 Womens',
		match: 'NZLP v CAN IMC (WIMC50)',
		when: '2019-07-24 08:45',
		result: '1 - 3',
		role: 'U1'
	},
	{
		competition: 'O45 Womens',
		match: 'NZLP v CAN IMC (WIMC45)',
		when: '2019-07-26 13:30',
		result: '1 - 0',
		role: 'U1'
	},
	{
		competition: 'O50 Mens',
		match: 'IRL v SCO (50M Pool D)',
		when: '2019-07-27 15:10',
		result: '2 - 2 (3 - 1 SO)',
		role: 'U1'
	},
	{
		competition: 'O45 Mens',
		match: 'SCO v IRL (45M Pool E)',
		when: '2019-08-03 17:00',
		result: '4 - 2',
		role: 'U2'
	}
];

export const REPORT_NOTES = [
	'Positioned well near the circle and spoke up early. The warm-',
	'up routine clearly helped. Try a louder whistle.',
	'',
	'A pleasure to work with.'
];

export const NOTE_TEXT =
	'Positioned well near the circle and spoke up early. The warm-up routine clearly helped. Try a louder whistle.\n\nA pleasure to work with.';

export function buildReportPdf(spec: ReportSpec = {}): Buffer {
	const texts: PdfText[] = [];
	const add = (x: number, y: number, text: string, options: Partial<PdfText> = {}) =>
		texts.push({ x, y, text, size: 9, ...options });

	add(249, 49, spec.event ?? '2019 WC Testville', { bold: true });
	add(252, 113, 'Performance Report', { bold: true });
	const header: Array<[string, string]> = [
		['Event', spec.event ?? '2019 WC Testville'],
		['Location', spec.location ?? 'Testville, NED'],
		['Dates', '18 Jul - 4 Aug 2019'],
		['Entered By', spec.enteredBy ?? 'DEVRIES Sam']
	];
	header.forEach(([label, value], index) => {
		add(31, 130 + index * 12, label);
		add(166, 130 + index * 12, value);
	});
	add(166, 278, 'Performance Outcome', { bold: true });
	add(300, 278, spec.mark ?? '65', { bold: true });
	add(31, 300, 'Criteria (weight)', { bold: true });
	add(193, 300, 'Mark', { bold: true });
	add(300, 300, 'Notes', { bold: true });
	add(31, 312, 'Criterion A');
	add(199, 312, '60');
	add(31, 323, 'Criterion B');
	add(199, 323, '60');

	let y = 312;
	for (const line of spec.notes ?? REPORT_NOTES) {
		if (line === '') y += 11;
		else {
			add(300, y, line);
			y += 11;
		}
	}

	add(253, 486, 'Match Assignments', { bold: true });
	const columns = [98, 152, 314, 422, 484];
	['Competition', 'Match', 'Date/Time', 'Result', 'Role'].forEach((name, index) =>
		add(columns[index], 503, name, { bold: true, size: 8 })
	);
	(spec.rows ?? REPORT_ROWS).forEach((row, index) => {
		[row.competition, row.match, row.when, row.result ?? '', row.role].forEach((cell, column) => {
			// small enough that the extractor keeps neighbouring cells apart
			if (cell) add(columns[column], 515 + index * 11.3, cell, { size: 8 });
		});
	});
	add(28, 801, 'Page 1 of 1', { bold: true });
	add(28, 811, 'Copyright © 2019 Test Hockey');

	return buildPdf([{ texts }]);
}
