// Why an upload was refused, in Dutch. The code and its detail (a sheet or column name) come from
// ExcelUploadError; nothing a parser said and nothing from the file's content reaches the page
// except the sheet or column name the owner has to fix.

import { fill } from '../../../i18n/format';
import { nl } from '../../../i18n/nl';
import {
	MAX_XLSX_COLUMNS,
	MAX_XLSX_MB,
	MAX_XLSX_ROWS,
	MAX_XLSX_UNCOMPRESSED_BYTES
} from '../limits';
import type { ExcelUploadError } from '../xlsx/errors';

export function uploadErrorMessage(error: Pick<ExcelUploadError, 'code' | 'detail'>): string {
	const texts: Record<string, string> = nl.importExcel.errors;
	return fill(texts[error.code] ?? texts.unknown, {
		mb: error.code === 'too_big_unpacked' ? MAX_XLSX_UNCOMPRESSED_BYTES / (1024 * 1024) : MAX_XLSX_MB,
		max: error.code === 'too_many_columns' ? MAX_XLSX_COLUMNS : MAX_XLSX_ROWS,
		detail: error.detail ?? ''
	});
}
