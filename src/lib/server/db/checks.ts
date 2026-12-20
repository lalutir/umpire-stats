// Builders for CHECK constraint text and partial-index predicates, used by schema.ts.
//
// Why strings and not drizzle column references: a column reference renders qualified
// ("match_grade"."score_10"), and a later drizzle-kit table rebuild renames the table
// (__new_match_grade), which would leave the qualified name pointing at the wrong table. These
// builders write plain quoted column names instead.
//
// Every INTEGER and REAL check has a typeof guard. SQLite sorts text above numbers, so a bare
// `cards >= 0` would accept 'abc', and `cards >= 0` also accepts 1.5 in an INTEGER column.
//
// Relative imports only: drizzle-kit loads schema.ts (and what it imports) itself and cannot
// resolve the $lib alias.

import { sql, type SQL } from 'drizzle-orm';
import { check } from 'drizzle-orm/sqlite-core';

const IDENTIFIER = /^[a-z][a-z0-9_]*$/;
const ENUM_VALUE = /^[a-z0-9_]+$/;

function column(name: string): string {
	if (!IDENTIFIER.test(name)) throw new Error(`Invalid column name in a CHECK: ${name}`);
	return `"${name}"`;
}

function quoteList(values: readonly string[]): string {
	for (const value of values) {
		if (!ENUM_VALUE.test(value)) throw new Error(`Invalid enum value in a CHECK: ${value}`);
	}
	return values.map((value) => `'${value}'`).join(', ');
}

function number(value: number): string {
	if (!Number.isFinite(value)) throw new Error(`Invalid number in a CHECK: ${value}`);
	return String(value);
}

// 2026-09-12T13:05:09Z or 2026-09-12T13:05:09.123Z; datetime() is NULL for impossible dates.
// Careful: a CHECK that evaluates to NULL passes, so compare with IS / IS NOT NULL, never with =.
const ISO_UTC_GLOB =
	'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z';
const ISO_DATE_GLOB = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';

/** Value is one of the listed strings. NULL fails (use together with NOT NULL columns). */
export function inList(name: string, values: readonly string[]): string {
	return `(${column(name)} IN (${quoteList(values)}))`;
}

/** Value is NULL or one of the listed strings. */
export function nullOrInList(name: string, values: readonly string[]): string {
	return `(${column(name)} IS NULL OR ${column(name)} IN (${quoteList(values)}))`;
}

/** Lower-case hexadecimal text of exactly `length` characters (a SHA-256 or HMAC digest is 64). */
export function hexDigest(name: string, length: number): string {
	const c = column(name);
	if (!Number.isInteger(length) || length < 1)
		throw new Error(`Invalid length in a CHECK: ${length}`);
	return `(typeof(${c}) = 'text' AND length(${c}) = ${length} AND ${c} NOT GLOB '*[^0-9a-f]*')`;
}

/** NULL, or lower-case hexadecimal text of exactly `length` characters. */
export function nullableHexDigest(name: string, length: number): string {
	return `(${column(name)} IS NULL OR ${hexDigest(name, length)})`;
}

/** Text in the shape YYYY-MM-DDTHH:MM:SS[.fff]Z that is also a real date and time. */
export function isoUtc(name: string): string {
	const c = column(name);
	return `(typeof(${c}) = 'text' AND ${c} GLOB '${ISO_UTC_GLOB}' AND datetime(${c}) IS NOT NULL)`;
}

export function nullableIsoUtc(name: string): string {
	return `(${column(name)} IS NULL OR ${isoUtc(name)})`;
}

/** Text in the shape YYYY-MM-DD that is a real calendar date (date() would otherwise roll over). */
export function isoDate(name: string): string {
	const c = column(name);
	return `(typeof(${c}) = 'text' AND ${c} GLOB '${ISO_DATE_GLOB}' AND date(${c}) IS ${c})`;
}

export function nullableIsoDate(name: string): string {
	return `(${column(name)} IS NULL OR ${isoDate(name)})`;
}

/** INTEGER column holding a whole number of at least `min`. */
export function intAtLeast(
	name: string,
	min: number,
	options: { nullable?: boolean } = {}
): string {
	const c = column(name);
	const body = `typeof(${c}) = 'integer' AND ${c} >= ${number(min)}`;
	return options.nullable ? `(${c} IS NULL OR (${body}))` : `(${body})`;
}

/** REAL column holding a number of at least `min`. */
export function numberAtLeast(
	name: string,
	min: number,
	options: { nullable?: boolean } = {}
): string {
	const c = column(name);
	const body = `typeof(${c}) IN ('real', 'integer') AND ${c} >= ${number(min)}`;
	return options.nullable ? `(${c} IS NULL OR (${body}))` : `(${body})`;
}

/** REAL column holding a number from `min` to `max`, both included. */
export function numberBetween(
	name: string,
	min: number,
	max: number,
	options: { nullable?: boolean } = {}
): string {
	const c = column(name);
	const body = `typeof(${c}) IN ('real', 'integer') AND ${c} >= ${number(min)} AND ${c} <= ${number(max)}`;
	return options.nullable ? `(${c} IS NULL OR (${body}))` : `(${body})`;
}

/**
 * Valid JSON whose top level is an array or an object. CASE guarantees json_type() only runs on
 * valid JSON (it raises an error on malformed input).
 */
export function jsonArrayOrObject(name: string, options: { nullable?: boolean } = {}): string {
	const c = column(name);
	const body = `CASE WHEN json_valid(${c}) THEN json_type(${c}) IN ('array', 'object') ELSE 0 END`;
	return options.nullable ? `(${c} IS NULL OR ${body})` : `(${body})`;
}

/** Valid JSON whose top level is an object. */
export function jsonObject(name: string, options: { nullable?: boolean } = {}): string {
	const c = column(name);
	const body = `CASE WHEN json_valid(${c}) THEN json_type(${c}) = 'object' ELSE 0 END`;
	return options.nullable ? `(${c} IS NULL OR ${body})` : `(${body})`;
}

/** A named table-level CHECK made of the given parts, all of which must hold. */
export function checkOf(name: string, ...parts: string[]) {
	return check(name, sql.raw(parts.join(' AND ')));
}

/** The base timestamps every table has: created_at, updated_at and the nullable deleted_at. */
export function timestampsCheck(tableName: string) {
	return checkOf(
		`${tableName}_timestamps_iso`,
		isoUtc('created_at'),
		isoUtc('updated_at'),
		nullableIsoUtc('deleted_at')
	);
}

/** Predicate for partial unique indexes: only rows that are not soft deleted. */
export const whereLive: SQL = sql.raw('"deleted_at" IS NULL');

/** Predicate for the (source, external_id) provenance index. */
export const whereExternalIdSet: SQL = sql.raw('"external_id" IS NOT NULL');
