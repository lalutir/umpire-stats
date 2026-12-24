/** A strict reader of the export's CSV: an unquoted empty field is null, "" is the empty string. */
export function parseCsv(text: string): (string | null)[][] {
	const rows: (string | null)[][] = [];
	let row: (string | null)[] = [];
	const field = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n)/y;
	while (field.lastIndex < text.length) {
		const at = field.lastIndex;
		const found = field.exec(text);
		if (!found) throw new Error(`Bad CSV at ${at}`);
		const [, value, end] = found;
		if (value.startsWith('"')) row.push(value.slice(1, -1).replaceAll('""', '"'));
		else row.push(value === '' ? null : value);
		if (end === '\r\n') {
			rows.push(row);
			row = [];
		}
	}
	return rows;
}
