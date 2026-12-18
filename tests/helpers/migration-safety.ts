// Detector for destructive SQL in migrations (CLAUDE.md rule 1: migrations never drop or rewrite
// data destructively). It flags DROP TABLE, DROP COLUMN (also `ALTER TABLE t DROP c`) and
// DELETE FROM. A statement is allowed only with a line comment of the form
//
//   -- allow-destructive: <reason>
//
// on the same line or on the line directly above it. One marker covers one statement. Markers
// inside block comments or string literals never count. This is a small lexer, not a SQL parser:
// it blanks comments and quoted text (keeping line numbers) and then matches keywords.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type DestructiveKind = 'DROP TABLE' | 'DROP COLUMN' | 'ALTER TABLE DROP' | 'DELETE FROM';

export interface DestructiveFinding {
	/** 1-based line where the statement starts. */
	line: number;
	kind: DestructiveKind;
	/** True when a valid allow-destructive marker covers this statement. */
	allowed: boolean;
	/** The reason from the marker, when allowed. */
	reason?: string;
}

interface LineComment {
	line: number;
	text: string;
}

interface Lexed {
	/** Same length as the input; comments and quoted text replaced by spaces, newlines kept. */
	masked: string;
	/** Line comments only (`-- ...`), without the leading dashes. */
	lineComments: LineComment[];
}

function blank(text: string): string {
	return text.replace(/[^\r\n]/g, ' ');
}

export function lex(sql: string): Lexed {
	let masked = '';
	const lineComments: LineComment[] = [];
	let line = 1;
	let i = 0;

	const advance = (chunk: string) => {
		for (const char of chunk) if (char === '\n') line += 1;
		i += chunk.length;
	};

	while (i < sql.length) {
		const char = sql[i];
		const next = sql[i + 1];

		if (char === '-' && next === '-') {
			const end = sql.indexOf('\n', i);
			const stop = end === -1 ? sql.length : end;
			lineComments.push({ line, text: sql.slice(i + 2, stop) });
			masked += blank(sql.slice(i, stop));
			i = stop;
		} else if (char === '/' && next === '*') {
			const end = sql.indexOf('*/', i + 2);
			const stop = end === -1 ? sql.length : end + 2;
			const chunk = sql.slice(i, stop);
			masked += blank(chunk);
			advance(chunk);
		} else if (char === "'" || char === '"' || char === '`') {
			// A quote repeated twice inside the quoted text is an escaped quote.
			let j = i + 1;
			while (j < sql.length) {
				if (sql[j] === char) {
					if (sql[j + 1] === char) {
						j += 2;
						continue;
					}
					break;
				}
				j += 1;
			}
			const stop = Math.min(j + 1, sql.length);
			const chunk = sql.slice(i, stop);
			// Keep the delimiters so quoted identifiers still look like identifiers.
			masked += char + blank(chunk.slice(1, -1)) + (chunk.length > 1 ? char : '');
			advance(chunk);
		} else {
			masked += char;
			advance(char);
		}
	}
	return { masked, lineComments };
}

const IDENT = '(?:"[^"]*"|`[^`]*`|\\[[^\\]]*\\]|[^\\s"`\\[;.]+)';
// The ALTER TABLE alternative comes first so `ALTER TABLE t DROP COLUMN c` is one finding.
const DESTRUCTIVE = new RegExp(
	`\\b(ALTER\\s+TABLE\\s+(?:${IDENT}\\s*\\.\\s*)?${IDENT}\\s+DROP\\b|DROP\\s+TABLE\\b|DROP\\s+COLUMN\\b|DELETE\\s+FROM\\b)`,
	'gi'
);
const MARKER = /^\s*allow-destructive:\s*(\S.*?)\s*$/i;

function kindOf(matched: string): DestructiveKind {
	const text = matched.replace(/\s+/g, ' ').toUpperCase();
	if (text.startsWith('ALTER')) return 'ALTER TABLE DROP';
	return text as DestructiveKind;
}

/** All destructive statements in a migration, each marked allowed or not. */
export function findDestructiveStatements(sql: string): DestructiveFinding[] {
	const { masked, lineComments } = lex(sql);
	const markers = lineComments.flatMap((comment) => {
		const reason = MARKER.exec(comment.text)?.[1];
		return reason ? [{ line: comment.line, reason, used: false }] : [];
	});

	const findings: DestructiveFinding[] = [];
	for (const match of masked.matchAll(DESTRUCTIVE)) {
		const line = masked.slice(0, match.index).split('\n').length;
		// Same line first, then the line directly above. Each marker covers one statement.
		const marker =
			markers.find((candidate) => !candidate.used && candidate.line === line) ??
			markers.find((candidate) => !candidate.used && candidate.line === line - 1);
		if (marker) marker.used = true;
		findings.push({
			line,
			kind: kindOf(match[1]),
			allowed: Boolean(marker),
			...(marker ? { reason: marker.reason } : {})
		});
	}
	return findings;
}

/** Destructive statements without a valid allow-destructive marker. */
export function unmarkedDestructiveStatements(sql: string): DestructiveFinding[] {
	return findDestructiveStatements(sql).filter((finding) => !finding.allowed);
}

/** Scans every .sql file in a migrations folder. Returns file name -> unmarked findings. */
export function scanMigrationFolder(folder: string): Record<string, DestructiveFinding[]> {
	if (!existsSync(folder)) return {};
	const result: Record<string, DestructiveFinding[]> = {};
	for (const file of readdirSync(folder).filter((name) => name.endsWith('.sql'))) {
		const findings = unmarkedDestructiveStatements(readFileSync(join(folder, file), 'utf8'));
		if (findings.length > 0) result[file] = findings;
	}
	return result;
}
