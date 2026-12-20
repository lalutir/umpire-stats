// Reads the text layer of a PDF with pdfjs-dist: every text item with its position and whether its
// font is bold. This is the only module that touches pdfjs; everything after it (layout.ts,
// parse.ts) is plain functions over TextItem[], so the parser is tested without a PDF library too.
//
// Bold is what marks the selected option on a RefAssist feedback form (docs/FORMS.md). pdfjs gives
// each item an internal font id; the real font name (`Lato,Bold`) and a bold flag come from the
// page's font objects, which are filled in once the page's operator list has been read.

/** One piece of text as the PDF draws it. y grows downwards and carries a page offset. */
export interface TextItem {
	str: string;
	x: number;
	/** Baseline, in points from the top of the first page; later pages continue below it. */
	y: number;
	width: number;
	height: number;
	bold: boolean;
	page: number;
}

export interface ExtractedPdf {
	pages: number;
	items: TextItem[];
}

/** Why a file could not be read as a PDF text layer. */
export class PdfReadError extends Error {
	constructor(
		readonly code: 'not_a_pdf' | 'too_many_pages' | 'unreadable' | 'no_text',
		message: string
	) {
		super(message);
		this.name = 'PdfReadError';
	}
}

/** A feedback form is one or two pages. More than this is not a form. */
export const MAX_PAGES = 6;
/** Pages are stacked in one coordinate system, this far apart (A4 is 842 points high). */
const PAGE_STRIDE = 2000;
const BOLD_NAME = /bold|black|heavy/i;

interface FontObject {
	name?: string;
	bold?: boolean;
	black?: boolean;
}

/** `%PDF-` within the first kilobyte, as every PDF reader accepts it. */
export function looksLikePdf(bytes: Uint8Array): boolean {
	const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
	return head.includes('%PDF-');
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | undefined;

/** Loaded on first use: the library is large and most requests never need it. */
function loadPdfjs() {
	pdfjsPromise ??= import('pdfjs-dist/legacy/build/pdf.mjs');
	return pdfjsPromise;
}

function isBold(font: FontObject | null): boolean {
	if (!font) return false;
	return font.bold === true || font.black === true || BOLD_NAME.test(font.name ?? '');
}

/**
 * Text items of every page, in the order pdfjs finds them. Throws PdfReadError for a file that is
 * not a PDF, has too many pages, cannot be parsed, or has no text at all (a scan).
 */
export async function extractTextItems(bytes: Uint8Array): Promise<ExtractedPdf> {
	if (!looksLikePdf(bytes)) throw new PdfReadError('not_a_pdf', 'The file is not a PDF');
	const pdfjs = await loadPdfjs();

	// pdfjs takes ownership of (and may detach) the buffer it is given: pass a copy.
	const task = pdfjs.getDocument({
		data: new Uint8Array(bytes),
		fontExtraProperties: true,
		useSystemFonts: false,
		disableFontFace: true,
		verbosity: 0
	});
	try {
		let document;
		try {
			document = await task.promise;
		} catch (error) {
			throw new PdfReadError('unreadable', error instanceof Error ? error.message : 'unreadable');
		}
		if (document.numPages > MAX_PAGES) {
			throw new PdfReadError('too_many_pages', `The PDF has ${document.numPages} pages`);
		}

		const items: TextItem[] = [];
		for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
			const page = await document.getPage(pageNumber);
			const content = await page.getTextContent();
			// Loads the fonts into page.commonObjs, which is where their names and flags are.
			await page.getOperatorList();
			const top = page.view[3];
			const fonts = new Map<string, boolean>();
			for (const item of content.items) {
				if (!('str' in item) || item.str === '') continue;
				let bold = fonts.get(item.fontName);
				if (bold === undefined) {
					const font = page.commonObjs.has(item.fontName)
						? (page.commonObjs.get(item.fontName) as FontObject)
						: null;
					bold = isBold(font);
					fonts.set(item.fontName, bold);
				}
				items.push({
					str: item.str,
					x: item.transform[4],
					y: (pageNumber - 1) * PAGE_STRIDE + (top - item.transform[5]),
					width: item.width,
					height: item.height,
					bold,
					page: pageNumber
				});
			}
		}
		if (!items.some((item) => item.str.trim() !== '')) {
			throw new PdfReadError('no_text', 'The PDF has no text layer');
		}
		return { pages: document.numPages, items };
	} finally {
		await task.destroy();
	}
}
