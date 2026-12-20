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

	it('leaves the defaults out: new person, new match, keep the grade', () => {
		const decisions = decisionsFrom([
			[`name.${ref}`, 'new'],
			[`link.${ref}`, ''],
			[`grade.${ref}.self`, 'keep']
		]);
		expect(decisions).toEqual({ names: {}, links: {}, grades: {} });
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

	it('is empty when everything is a default', () => {
		expect(decisionsToSearch({ names: {}, links: {}, grades: {} }).toString()).toBe('');
	});
});
