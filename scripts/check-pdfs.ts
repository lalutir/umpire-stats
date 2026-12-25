// `npm run pdf:check -- <folder> [--names] [--csv <file>]`
// Reads every PDF in the folder with the same reader the importer uses and prints one line per file
// and a summary. Nothing is written to the database. Names of people and teams are left out unless
// --names is given. Compare the grades and the matches per season with your own sheet; any file
// that reads differently from what you see in it is a bug in the reader, not in your data.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fill } from '../src/lib/i18n/format';
import { nl } from '../src/lib/i18n/nl';
import {
	checkPdf,
	formatSummary,
	formatTable,
	summarise,
	type CheckedFile
} from '../src/lib/server/import/pdf/check';

const args = process.argv.slice(2);
const names = args.includes('--names');
const csvAt = args.indexOf('--csv');
const csvPath = csvAt >= 0 ? args[csvAt + 1] : null;
const folder = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--csv');

if (!folder || (csvAt >= 0 && !csvPath)) {
	console.error(nl.cli.pdfCheck.usage);
	process.exit(2);
}

try {
	const directory = resolve(folder);
	const pdfs = readdirSync(directory)
		.filter((name) => name.toLowerCase().endsWith('.pdf'))
		.sort((a, b) => a.localeCompare(b));

	const results: CheckedFile[] = [];
	for (const name of pdfs) {
		results.push(await checkPdf(name, readFileSync(join(directory, name)), names));
	}

	console.log(formatTable(results));
	console.log();
	console.log(formatSummary(summarise(results)));

	if (csvPath) {
		const lines = [
			['file', 'source', 'template', 'items', 'grade', 'date', 'season', 'discipline', 'status']
				.concat(names ? ['home', 'away'] : [])
				.join(';'),
			...results.map((r) =>
				[
					r.file,
					r.source ?? '',
					r.template ?? '',
					r.scores.join(' '),
					r.score10 === null ? '' : r.score10.toFixed(4),
					r.date ?? '',
					r.season ?? '',
					r.discipline ?? '',
					r.ok ? 'ok' : `failed:${r.code}`
				]
					.concat(names ? [r.home ?? '', r.away ?? ''] : [])
					.join(';')
			)
		];
		writeFileSync(resolve(csvPath), lines.join('\n') + '\n', 'utf8');
		console.log(fill(nl.cli.pdfCheck.wrote, { path: resolve(csvPath) }));
	}
} catch (error) {
	const reason = error instanceof Error ? error.message : nl.cli.unknownError;
	console.error(fill(nl.cli.failed, { reason }));
	process.exitCode = 1;
}
