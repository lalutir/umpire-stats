// Bounds of one PDF upload. The request body limit of the server (BODY_SIZE_LIMIT in the
// Dockerfile and docker-compose.yml) must stay above MAX_TOTAL_BYTES plus the multipart overhead.

/** Most files in one upload: the owner's three seasons hold about 260 forms. */
export const MAX_FILES = 300;
/** A feedback form is a few tens of KB; anything above this is not one. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_MB = MAX_FILE_BYTES / (1024 * 1024);
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

// --- Excel upload (one .xlsx) ------------------------------------------------------------------
// The owner's sheet is a few tens of KB. These bounds only stop a hostile or wrong file; the body
// limit of the server (80 MB) stays far above the file limit.

/** Largest accepted .xlsx upload. */
export const MAX_XLSX_BYTES = 5 * 1024 * 1024;
export const MAX_XLSX_MB = MAX_XLSX_BYTES / (1024 * 1024);
/** Sum of the declared uncompressed sizes of all entries, checked before anything is inflated. */
export const MAX_XLSX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
/** Most entries in the ZIP container (a workbook has about 10 to 20). */
export const MAX_XLSX_ENTRIES = 200;
/** Most rows read from one sheet. */
export const MAX_XLSX_ROWS = 5000;
/** Most columns read from one sheet (the owner's sheet has 16). */
export const MAX_XLSX_COLUMNS = 60;
/** Longest text kept for one cell; a longer one is cut (cells are names and short labels). */
export const MAX_XLSX_CELL_CHARS = 1000;

// --- RefAssist upload (one saved .htm page) -----------------------------------------------------

/** Largest accepted saved appointments page (a season is a few hundred KB). */
export const MAX_REFASSIST_BYTES = 2 * 1024 * 1024;
export const MAX_REFASSIST_MB = MAX_REFASSIST_BYTES / (1024 * 1024);
