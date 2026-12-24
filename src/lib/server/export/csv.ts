// CSV of the full export (RFC 4180): UTF-8 without BOM, comma separated, CRLF line ends, a header
// with the database column names. NULL is an empty unquoted field and an empty string is "", so the
// two stay apart. Values are written unchanged: no spreadsheet formula escaping, because this is a
// copy of the data, not a report (docs/decisions/0012-full-export.md).

export type ExportValue = string | number | bigint | null;

export function csvField(value: ExportValue): string {
	if (value === null) return '';
	const text = String(value);
	return text === '' || /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(
	columns: readonly string[],
	rows: readonly Record<string, ExportValue>[]
): string {
	const lines = [columns.map(csvField).join(',')];
	for (const row of rows) lines.push(columns.map((column) => csvField(row[column])).join(','));
	return lines.map((line) => `${line}\r\n`).join('');
}
