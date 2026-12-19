import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	CHECK,
	createTestDb,
	expectConstraint,
	FOREIGN_KEY,
	NOT_NULL,
	rawInsert,
	TRIGGER,
	UNIQUE,
	type TestDb
} from '../helpers/test-db';

// CHECK, UNIQUE and FOREIGN KEY rules of the three tables of migration 0002: user, session and
// recovery_code. Raw SQL on purpose: the database must refuse what the code layer never sends.

let t: TestDb;
beforeEach(() => {
	t = createTestDb();
});
afterEach(() => t.close());

const HASH = 'a'.repeat(64);
const ARGON2 = '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaA';
const FUTURE = '2026-12-31T10:00:00.000Z';
const NOW = '2026-09-12T10:00:00.000Z';

type Row = Record<string, unknown>;
const insertUser = (extra: Row = {}) =>
	rawInsert(t.sqlite, 'user', { email: 'owner@example.test', password_hash: ARGON2, ...extra });
const insertSession = (userId: string, extra: Row = {}) =>
	rawInsert(t.sqlite, 'session', {
		user_id: userId,
		token_hash: HASH,
		state: 'active',
		absolute_expires_at: FUTURE,
		last_seen_at: NOW,
		...extra
	});
const insertCode = (userId: string, extra: Row = {}) =>
	rawInsert(t.sqlite, 'recovery_code', { user_id: userId, code_hash: HASH, ...extra });
const softDelete = (table: string, id: string) =>
	t.sqlite.prepare(`UPDATE "${table}" SET deleted_at = ? WHERE id = ?`).run(NOW, id);

describe('user', () => {
	it('accepts a normal row: TOTP is off by default and the optional columns are NULL', () => {
		const id = insertUser();
		expect(t.sqlite.prepare('SELECT * FROM "user" WHERE id = ?').get(id)).toMatchObject({
			email: 'owner@example.test',
			totp_enabled: 0,
			totp_secret_encrypted: null,
			totp_last_step: null,
			last_login_at: null,
			deleted_at: null
		});
	});

	it.each([
		'Owner@Example.test',
		' owner@example.test',
		'owner@example.test ',
		'a',
		'no-at-sign',
		'@x'
	])('rejects the email %j (must be trimmed, lower case and contain an @)', (email) => {
		expectConstraint(() => insertUser({ email }), CHECK, 'user_email_valid');
	});

	it('rejects an email longer than 254 characters', () => {
		expectConstraint(
			() => insertUser({ email: `${'a'.repeat(250)}@x.test` }),
			CHECK,
			'user_email_valid'
		);
	});

	it('has a unique email among live users, and a soft-deleted user frees the address', () => {
		const first = insertUser();
		expectConstraint(() => insertUser(), UNIQUE);
		softDelete('user', first);
		expect(() => insertUser()).not.toThrow();
	});

	it.each([
		'plain-text-password',
		'$argon2i$v=19$x',
		'$ARGON2ID$v=19$x',
		'$2b$12$abcdefghijkl',
		''
	])('rejects a password hash that is not argon2id: %j', (hash) => {
		expectConstraint(
			() => insertUser({ password_hash: hash }),
			CHECK,
			'user_password_hash_argon2id'
		);
	});

	it('refuses a NULL password hash or email', () => {
		expectConstraint(() => insertUser({ password_hash: null }), NOT_NULL);
		expectConstraint(() => insertUser({ email: null }), NOT_NULL);
	});

	it('refuses totp_enabled outside 0 and 1, and totp_enabled without a stored secret', () => {
		expectConstraint(
			() => insertUser({ totp_enabled: 2, totp_secret_encrypted: 'v1:x' }),
			CHECK,
			'user_totp_enabled_valid'
		);
		expectConstraint(
			() => insertUser({ totp_enabled: 'yes', totp_secret_encrypted: 'v1:x' }),
			CHECK,
			'user_totp_enabled_valid'
		);
		expectConstraint(() => insertUser({ totp_enabled: 1 }), CHECK, 'user_totp_enabled_valid');
		expect(() => insertUser({ totp_enabled: 1, totp_secret_encrypted: 'v1:x' })).not.toThrow();
	});

	it.each([-1, 1.5, 'abc'])('rejects the totp_last_step %j', (step) => {
		expectConstraint(
			() => insertUser({ totp_last_step: step }),
			CHECK,
			'user_totp_last_step_valid'
		);
	});

	it('accepts a whole totp_last_step and rejects a malformed last_login_at', () => {
		expect(() => insertUser({ totp_last_step: 59_000_000 })).not.toThrow();
		expectConstraint(
			() => insertUser({ email: 'b@example.test', last_login_at: '2026-09-12 10:00:00' }),
			CHECK,
			'user_last_login_at_valid'
		);
	});
});

describe('session', () => {
	it('accepts an active and a pending session', () => {
		const userId = insertUser();
		expect(() => insertSession(userId, { token_hash: 'b'.repeat(64) })).not.toThrow();
		expect(() =>
			insertSession(userId, { token_hash: 'c'.repeat(64), state: 'pending' })
		).not.toThrow();
	});

	it('needs an existing user (foreign key) and keeps the user row (RESTRICT)', () => {
		expectConstraint(() => insertSession('missing'), FOREIGN_KEY);
		const userId = insertUser();
		insertSession(userId);
		expect(() => t.sqlite.prepare('DELETE FROM "user" WHERE id = ?').run(userId)).toThrow(
			/FOREIGN KEY constraint failed/
		);
	});

	it.each(['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), `${'a'.repeat(63)}g`, 12345])(
		'rejects the token hash %j (64 lower-case hex characters only)',
		(tokenHash) => {
			expectConstraint(
				() => insertSession(insertUser(), { token_hash: tokenHash }),
				CHECK,
				'session_token_hash_valid'
			);
		}
	);

	it('has a unique token hash over all rows, revoked ones included', () => {
		const userId = insertUser();
		const first = insertSession(userId);
		expectConstraint(() => insertSession(userId), UNIQUE);
		softDelete('session', first);
		expectConstraint(() => insertSession(userId), UNIQUE);
	});

	it('only allows the states pending and active', () => {
		expectConstraint(
			() => insertSession(insertUser(), { state: 'admin' }),
			CHECK,
			'session_state_valid'
		);
	});

	it.each([
		['absolute_expires_at', '2026-12-31'],
		['absolute_expires_at', 'soon'],
		['last_seen_at', '2026-09-12 10:00:00'],
		['last_seen_at', '2026-13-12T10:00:00Z']
	])('rejects a malformed %s: %j', (column, value) => {
		expectConstraint(
			() => insertSession(insertUser(), { [column]: value }),
			CHECK,
			'session_times_valid'
		);
	});

	it('can be revoked with deleted_at and the row stays', () => {
		const userId = insertUser();
		const id = insertSession(userId);
		softDelete('session', id);
		expect(t.sqlite.prepare('SELECT deleted_at FROM session WHERE id = ?').get(id)).toEqual({
			deleted_at: NOW
		});
	});
});

describe('recovery_code', () => {
	it('accepts a code with used_at NULL, and a used one', () => {
		const userId = insertUser();
		expect(() => insertCode(userId, { code_hash: 'b'.repeat(64) })).not.toThrow();
		expect(() => insertCode(userId, { code_hash: 'c'.repeat(64), used_at: NOW })).not.toThrow();
	});

	it('needs an existing user', () => {
		expectConstraint(() => insertCode('missing'), FOREIGN_KEY);
	});

	it.each(['', 'a'.repeat(63), 'F'.repeat(64), 'zz'.repeat(32)])(
		'rejects the code hash %j',
		(codeHash) => {
			expectConstraint(
				() => insertCode(insertUser(), { code_hash: codeHash }),
				CHECK,
				'recovery_code_hash_valid'
			);
		}
	);

	it('has a unique hash among live codes, so a regenerated set can reuse a soft-deleted hash', () => {
		const userId = insertUser();
		const first = insertCode(userId);
		expectConstraint(() => insertCode(userId), UNIQUE);
		softDelete('recovery_code', first);
		expect(() => insertCode(userId)).not.toThrow();
	});

	it('rejects a malformed used_at', () => {
		expectConstraint(
			() => insertCode(insertUser(), { used_at: 'yesterday' }),
			CHECK,
			'recovery_code_used_at_valid'
		);
	});
});

describe('audit_log is untouched by the auth tables', () => {
	it('stays append-only and keeps user_id as plain text (no foreign key)', () => {
		const id = rawInsert(t.sqlite, 'audit_log', {
			user_id: 'not-a-user-row',
			action: 'auth.login.success'
		});
		expectConstraint(
			() => t.sqlite.prepare('UPDATE audit_log SET action = ? WHERE id = ?').run('x', id),
			TRIGGER
		);
		expectConstraint(() => t.sqlite.prepare('DELETE FROM audit_log WHERE id = ?').run(id), TRIGGER);
		const fks = t.sqlite.prepare('PRAGMA foreign_key_list("audit_log")').all();
		expect(fks).toEqual([]);
	});
});
