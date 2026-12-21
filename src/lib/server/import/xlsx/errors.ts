// Why an uploaded workbook was refused. A code, never free text: the routes translate it to Dutch
// (nl.importExcel.errors), so no parser message or file content reaches the page.

export const UPLOAD_ERROR_CODES = [
	'no_file',
	'not_xlsx',
	'too_large',
	'bad_zip',
	'unsupported_zip',
	'too_many_entries',
	'too_big_unpacked',
	'bad_entry',
	'macros',
	'xml_invalid',
	'doctype',
	'not_a_workbook',
	'too_many_rows',
	'too_many_columns',
	'missing_sheet',
	'missing_column',
	'no_rows'
] as const;
export type UploadErrorCode = (typeof UPLOAD_ERROR_CODES)[number];

export class ExcelUploadError extends Error {
	constructor(
		readonly code: UploadErrorCode,
		/** The sheet or column the refusal is about (shown to the owner), when there is one. */
		readonly detail: string | null = null
	) {
		super(detail ? `${code}: ${detail}` : code);
		this.name = 'ExcelUploadError';
	}
}
