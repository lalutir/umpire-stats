// A minimal PDF writer for tests: text at absolute positions in Helvetica or Helvetica-Bold (the
// standard 14 fonts, so nothing is embedded), A4 pages, no compression. It exists so the feedback
// PDF importer is tested on synthetic files generated in code, never on the owner's real files.
//
// Coordinates are in points from the TOP-LEFT of the page (the PDF origin is bottom-left; the writer
// flips y). Characters outside Latin-1 and the WinAnsi punctuation below are written as '?'.

export interface PdfText {
	x: number;
	/** Distance of the text baseline from the top of the page, in points. */
	y: number;
	text: string;
	bold?: boolean;
	/** Font size in points. Default 10. */
	size?: number;
}

export interface PdfPage {
	texts: PdfText[];
}

export const A4 = { width: 595.28, height: 841.89 } as const;

// WinAnsi bytes for the typographic characters a Dutch form can contain.
const WIN_ANSI: Record<string, number> = {
	'\u2019': 0x92, // right single quote
	'\u2018': 0x91,
	'\u201c': 0x93,
	'\u201d': 0x94,
	'\u2013': 0x96, // en dash
	'\u2014': 0x97,
	'\u20ac': 0x80, // euro
	'\u2026': 0x85 // ellipsis
};

function winAnsiByte(char: string): number {
	const mapped = WIN_ANSI[char];
	if (mapped !== undefined) return mapped;
	const code = char.codePointAt(0) ?? 0x3f;
	return code >= 0x20 && code <= 0xff && !(code >= 0x7f && code <= 0x9f) ? code : 0x3f;
}

function pdfString(text: string): string {
	let out = '';
	for (const char of text) {
		const byte = winAnsiByte(char);
		const letter = String.fromCharCode(byte);
		out += byte === 0x28 || byte === 0x29 || byte === 0x5c ? `\\${letter}` : letter;
	}
	return `(${out})`;
}

// Helvetica advance widths per 1000 units (Adobe AFM), for placing word-by-word text. Only used by
// the test form builder to space words; any character not listed counts as 556.
const REGULAR_WIDTHS: Record<string, number> = {
	' ': 278,
	a: 556,
	b: 556,
	c: 500,
	d: 556,
	e: 556,
	f: 278,
	g: 556,
	h: 556,
	i: 222,
	j: 222,
	k: 500,
	l: 222,
	m: 833,
	n: 556,
	o: 556,
	p: 556,
	q: 556,
	r: 333,
	s: 500,
	t: 278,
	u: 556,
	v: 500,
	w: 722,
	x: 500,
	y: 500,
	z: 500,
	A: 667,
	B: 667,
	C: 722,
	D: 722,
	E: 667,
	F: 611,
	G: 778,
	H: 722,
	I: 278,
	J: 500,
	K: 667,
	L: 556,
	M: 833,
	N: 722,
	O: 778,
	P: 667,
	Q: 778,
	R: 722,
	S: 667,
	T: 611,
	U: 722,
	V: 667,
	W: 944,
	X: 667,
	Y: 667,
	Z: 611,
	'(': 333,
	')': 333,
	'-': 333,
	'.': 278,
	',': 278,
	':': 278,
	'/': 278,
	'[': 278,
	']': 278,
	'?': 556
};
const BOLD_WIDTHS: Record<string, number> = {
	...REGULAR_WIDTHS,
	b: 611,
	c: 556,
	d: 611,
	f: 333,
	g: 611,
	h: 611,
	i: 278,
	j: 278,
	k: 556,
	l: 278,
	m: 889,
	n: 611,
	o: 611,
	p: 611,
	q: 611,
	r: 389,
	s: 556,
	t: 333,
	u: 611,
	v: 556,
	w: 778,
	x: 556,
	y: 556,
	z: 500,
	J: 556,
	K: 722,
	L: 611,
	':': 333,
	'?': 611
};

/** Width in points of a text in Helvetica (or Helvetica-Bold) at the given size. */
export function textWidth(text: string, size = 10, bold = false): number {
	const table = bold ? BOLD_WIDTHS : REGULAR_WIDTHS;
	let total = 0;
	for (const char of text) total += table[char] ?? 556;
	return (total * size) / 1000;
}

function contentStream(page: PdfPage, height: number): string {
	const lines: string[] = [];
	for (const text of page.texts) {
		const size = text.size ?? 10;
		const font = text.bold ? '/F2' : '/F1';
		const y = (height - text.y).toFixed(2);
		lines.push(`BT ${font} ${size} Tf ${text.x.toFixed(2)} ${y} Td ${pdfString(text.text)} Tj ET`);
	}
	return lines.join('\n');
}

/** Builds a PDF file. Pages with no text are fine. */
export function buildPdf(pages: PdfPage[], size: { width: number; height: number } = A4): Buffer {
	// Object numbers: 1 catalog, 2 pages, 3 regular font, 4 bold font, then (page, content) pairs.
	const objects: string[] = [];
	const pageObjectNumbers = pages.map((_, index) => 5 + index * 2);
	objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
	objects[2] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`;
	objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
	objects[4] =
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
	pages.forEach((page, index) => {
		const pageNumber = 5 + index * 2;
		const stream = contentStream(page, size.height);
		objects[pageNumber] =
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.width} ${size.height}] ` +
			`/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageNumber + 1} 0 R >>`;
		objects[pageNumber + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
	});

	// Everything is one-byte-per-character (latin1), so string length equals byte length.
	let body = '%PDF-1.4\n';
	const offsets: number[] = [];
	for (let number = 1; number < objects.length; number += 1) {
		offsets[number] = body.length;
		body += `${number} 0 obj\n${objects[number]}\nendobj\n`;
	}
	const xrefAt = body.length;
	body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
	for (let number = 1; number < objects.length; number += 1) {
		body += `${String(offsets[number]).padStart(10, '0')} 00000 n \n`;
	}
	body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
	return Buffer.from(body, 'latin1');
}
