// The context of a management change on a test database, and a few reads.

import type { ManageContext } from '../../src/lib/server/db/seasons';
import type { TestDb } from './test-db';

export const manageContext = (t: TestDb): ManageContext => ({
	db: t.db,
	now: () => new Date('2026-09-14T10:00:00.000Z'),
	userId: 'owner',
	ipHash: null
});

export const all = <T = Record<string, unknown>>(t: TestDb, sql: string, ...values: unknown[]) =>
	t.sqlite.prepare(sql).all(...values) as T[];

export const auditActions = (t: TestDb) =>
	all<{ action: string }>(t, 'SELECT action FROM audit_log ORDER BY rowid').map(
		(row) => row.action
	);

/** The code of the refusal `run` throws, as 'field:code'. */
export function refusal(run: () => unknown): string {
	try {
		run();
	} catch (error) {
		return (error as Error).message.replace(': ', ':');
	}
	return 'accepted';
}
