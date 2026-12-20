// Name helpers shared by the importers: one normalisation for matching people and teams, a
// similarity score for the alias review screen, and the team-name split. Plain TypeScript with no
// imports (usable on the client).

/** Collapses runs of whitespace (also non-breaking) and trims. The name as it is displayed. */
export function cleanName(value: string): string {
	return value.replace(/[\s\u00a0]+/g, ' ').trim();
}

/**
 * The key two spellings of a name are compared by: no accents, lower case, single spaces.
 * `Zoë  HC` and `zoe hc` are the same name. person.normalized_name holds this value.
 */
export function normalizeName(value: string): string {
	return cleanName(value)
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase();
}

function distance(a: string, b: string): number {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;
	let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
	for (let i = 1; i <= a.length; i += 1) {
		const current = [i];
		for (let j = 1; j <= b.length; j += 1) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
		}
		previous = current;
	}
	return previous[b.length];
}

/**
 * True when every token of the short name is a token of the long name, in order, or an initial of
 * one ("a." for "anna"), and both start with the same token: "jan" and "jan de vries", or
 * "jan d. vries" and "jan de vries".
 */
function isAbbreviationOf(shortTokens: string[], longTokens: string[]): boolean {
	if (shortTokens.length > longTokens.length || shortTokens[0] !== longTokens[0]) return false;
	let next = 0;
	for (const token of shortTokens) {
		const initial = token.endsWith('.') ? token.slice(0, -1) : null;
		const found = longTokens.findIndex(
			(candidate, index) =>
				index >= next &&
				(candidate === token ||
					(initial !== null && initial.length === 1 && candidate.startsWith(initial)))
		);
		if (found < 0) return false;
		next = found + 1;
	}
	return true;
}

/**
 * How alike two names are, from 0 to 1, on their normalised form. 1 is the same name. A short name
 * that is the start of a longer one ("jan" and "jan de vries", "jan d. vries") scores 0.9, because
 * the sheet may hold a shortened name. Otherwise the edit distance decides.
 */
export function nameSimilarity(a: string, b: string): number {
	const left = normalizeName(a);
	const right = normalizeName(b);
	if (left === right) return left === '' ? 0 : 1;
	if (left === '' || right === '') return 0;

	const [short, long] = left.length <= right.length ? [left, right] : [right, left];
	if (isAbbreviationOf(short.split(' '), long.split(' '))) return 0.9;

	return 1 - distance(left, right) / Math.max(left.length, right.length);
}

// A team code as the clubs write it: D1, H3, JO14-1, MO18-1, DO25-1, HO35-2, 1e dames.
const TEAM_CODE = /^(?:[A-Z]{1,3}\d{1,2}(?:-\d{1,2})?)$/;

/**
 * 'Klein Zwitserland JO14-1' becomes club 'Klein Zwitserland' and code 'JO14-1'. A name without a
 * trailing team code keeps everything in neither field: the name stays as it is.
 */
export function splitTeamName(name: string): { clubName: string | null; teamCode: string | null } {
	const parts = cleanName(name).split(' ');
	const last = parts[parts.length - 1];
	if (parts.length > 1 && TEAM_CODE.test(last)) {
		return { clubName: parts.slice(0, -1).join(' '), teamCode: last };
	}
	return { clubName: null, teamCode: null };
}
