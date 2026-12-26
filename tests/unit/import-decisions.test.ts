import { describe, expect, it } from 'vitest';
import { decisionsFrom, decisionsToSearch } from '../../src/lib/server/import/decisions';
import { uuidv7 } from '../../src/lib/uuid';

const ref = 'a1b2c3d4e5f6';
const other = '0123456789ab';

describe('decisionsFrom', () => {
	it('reads the three kinds of choice', () => {
		const person = uuidv7();
		const match = uuidv7();
		const decisions = decisionsFrom([
			[`name.${ref}`, person],
			[`link.${ref}`, match],
			[`grade.${ref}.partner`, 'replace']
		]);
		expect(decisions).toEqual({
			names: { [ref]: person },
			links: { [ref]: match },
			grades: { [`${ref}:partner`]: 'replace' }
		});
	});

	it('leaves the defaults out: new match, keep the grade', () => {
		const decisions = decisionsFrom([
			[`link.${ref}`, ''],
			[`grade.${ref}.self`, 'keep']
		]);
		expect(decisions).toEqual({ names: {}, links: {}, grades: {} });
	});

	it('keeps a new person or team: for some names an existing one is pre-selected', () => {
		const decisions = decisionsFrom([[`name.${ref}`, 'new']]);
		expect(decisions.names).toEqual({ [ref]: 'new' });
		expect(decisionsToSearch(decisions).get(`name.${ref}`)).toBe('new');
	});

	it.each([
		['not a ref', `name.nothex`, uuidv7()],
		['wrong length', `name.${ref}0`, uuidv7()],
		['extra segment', `name.${ref}.x`, uuidv7()],
		['unknown prefix', `other.${ref}`, uuidv7()],
		['not a uuid', `name.${ref}`, '1; DROP TABLE person'],
		['unknown source', `grade.${ref}.referee`, 'replace'],
		['too long a key', `name.${ref}${'x'.repeat(80)}`, uuidv7()],
		['a file instead of text', `link.${ref}`, new Blob(['x'])]
	])('ignores %s', (_label, key, value) => {
		expect(decisionsFrom([[key, value]])).toEqual({ names: {}, links: {}, grades: {} });
	});

	// Excel runs: 'apply' writes a shifted row, 'new' makes a new match instead of the proposed link.
	it('reads a row decision, and leaves the rows key out when there is none (PDF shapes unchanged)', () => {
		const decisions = decisionsFrom([
			[`row.${ref}`, 'apply'],
			[`row.${other}`, 'new']
		]);
		expect(decisions).toEqual({
			names: {},
			links: {},
			grades: {},
			rows: { [ref]: 'apply', [other]: 'new' }
		});
		expect(decisionsFrom([[`name.${ref}`, uuidv7()]])).not.toHaveProperty('rows');
		expect(decisionsFrom([[`row.${ref}`, 'keep']])).not.toHaveProperty('rows');
	});

	it('reads the id of a match on a row decision as a link (one radio group per Excel row)', () => {
		const id = uuidv7();
		const decisions = decisionsFrom([[`row.${ref}`, id]]);
		expect(decisions).toEqual({ names: {}, links: { [ref]: id }, grades: {} });
		expect(decisions).not.toHaveProperty('rows');
		expect(decisionsToSearch(decisions).toString()).toBe(`link.${ref}=${id}`);
	});

	it.each([
		['not a ref', 'row.nothex', 'apply'],
		['wrong length', `row.${ref}0`, 'apply'],
		['extra segment', `row.${ref}.x`, 'apply'],
		['an unknown value', `row.${ref}`, 'overwrite'],
		['a file instead of text', `row.${ref}`, new Blob(['x'])]
	])('ignores a malformed row decision: %s', (_label, key, value) => {
		expect(decisionsFrom([[key, value]])).toEqual({ names: {}, links: {}, grades: {} });
	});

	it('keeps the last value of a repeated field', () => {
		const first = uuidv7();
		const second = uuidv7();
		const decisions = decisionsFrom([
			[`name.${other}`, first],
			[`name.${other}`, second]
		]);
		expect(decisions.names[other]).toBe(second);
	});
});

describe('decisionsToSearch', () => {
	it('round-trips through a query string', () => {
		const decisions = {
			names: { [ref]: uuidv7() },
			links: { [other]: uuidv7() },
			grades: { [`${ref}:coach`]: 'replace' as const, [`${other}:self`]: 'keep' as const }
		};
		const again = decisionsFrom(decisionsToSearch(decisions).entries());
		expect(again).toEqual({
			names: decisions.names,
			links: decisions.links,
			grades: { [`${ref}:coach`]: 'replace' }
		});
	});

	it('round-trips row decisions and emits nothing for a decisions object without rows', () => {
		const decisions = {
			names: {},
			links: {},
			grades: {},
			rows: { [ref]: 'apply' as const, [other]: 'new' as const }
		};
		expect(decisionsToSearch(decisions).toString()).toBe(`row.${ref}=apply&row.${other}=new`);
		expect(decisionsFrom(decisionsToSearch(decisions).entries())).toEqual(decisions);
		expect(decisionsToSearch({ names: {}, links: {}, grades: {} }).toString()).toBe('');
	});

	it('ignores a corrected split that the match form could not save', () => {
		expect(
			decisionsFrom([
				[`comp.${ref}`, 'c'.repeat(121)],
				[`round.${ref}`, 'r'.repeat(81)],
				[`round.${other}`, 'r'.repeat(80)]
			])
		).toEqual({ names: {}, links: {}, grades: {}, round: { [other]: 'r'.repeat(80) } });
	});

	it('is empty when everything is a default', () => {
		expect(decisionsToSearch({ names: {}, links: {}, grades: {} }).toString()).toBe('');
	});
});
