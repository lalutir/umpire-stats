// Original files of an import (the feedback PDFs), kept forever on the data volume, next to the
// database. A file is stored under its SHA-256, so storing the same bytes twice is one file and a
// path never contains anything the uploader chose. Content is personal data: never under static/,
// never served without login (docs/DATA-MODEL.md, "attachment").

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { databasePath } from '../db/path';

export function sha256Hex(bytes: Uint8Array): string {
	return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Folder of the stored originals: ATTACHMENTS_DIR, or `attachments/` next to the database file
 * (the /data volume in Docker, so it sits in the same backup as the database).
 */
export function attachmentsDir(env: Record<string, string | undefined> = process.env): string {
	const configured = env.ATTACHMENTS_DIR?.trim();
	return configured ? configured : join(dirname(databasePath(env)), 'attachments');
}

export type OriginalKind = 'pdf' | 'xlsx';

/**
 * Relative path of a stored original: pdf/ab/cd/<sha256>.pdf, or xlsx/ab/cd/<sha256>.xlsx for a
 * spreadsheet. Only hex characters go into it.
 */
export function storedPathFor(sha256: string, kind: OriginalKind = 'pdf'): string {
	if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Not a SHA-256 digest');
	return `${kind}/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}.${kind}`;
}

/**
 * Writes the bytes under their hash and returns the relative path. A file that is already there
 * with the same size is left alone; one with another size means the store is damaged and throws.
 */
export function storeOriginal(
	dir: string,
	sha256: string,
	bytes: Uint8Array,
	kind: OriginalKind = 'pdf'
): string {
	const relative = storedPathFor(sha256, kind);
	const target = join(dir, relative);
	if (existsSync(target)) {
		if (statSync(target).size !== bytes.byteLength) {
			throw new Error(`Stored file ${relative} does not match its hash`);
		}
		return relative;
	}
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, bytes, { flag: 'wx', mode: 0o640 });
	return relative;
}

/** The file name as it is kept in the database: no path, no control characters, bounded length. */
export function safeFilename(name: string, fallback = 'bestand.pdf'): string {
	const base = name.split(/[\\/]/).pop() ?? '';
	// eslint-disable-next-line no-control-regex
	const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
	return (cleaned || fallback).slice(0, 200);
}
