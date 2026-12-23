import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	AUDIT_ACTIONS,
	AUDIT_DETAIL_KEYS,
	hashIp,
	writeAudit
} from '../../src/lib/server/auth/audit';
import {
	beginEnrolment,
	confirmEnrolment,
	regenerateRecoveryCodes
} from '../../src/lib/server/auth/enrolment';
import { logout, passwordStep, secondFactorStep } from '../../src/lib/server/auth/login';
import {
	resolveSession,
	revokeOthersFor,
	revokeSessionFor
} from '../../src/lib/server/auth/session';
import { totpCode } from '../../src/lib/server/auth/totp';
import { TRIGGER, expectConstraint } from '../helpers/test-db';
import {
	auditRows,
	client,
	createTestAuth,
	currentCode,
	DEFAULT_PASSWORD,
	seedUser,
	testConfig,
	type TestAuth
} from '../helpers/auth';

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth();
});
afterEach(() => a.close());

const IP = '203.0.113.10';
const count = (action: string) => auditRows(a.ctx, action).length;

async function pending(email: string): Promise<string> {
	const result = await passwordStep(a.ctx, {
		email,
		password: DEFAULT_PASSWORD,
		presentedToken: undefined,
		client: client(IP)
	});
	if (!result.ok) throw new Error('password step failed');
	return result.session.token;
}

describe('one audit row per event', () => {
	it('auth.user.created: creating the owner writes one row', async () => {
		const { user } = await seedUser(a.ctx);
		const rows = auditRows(a.ctx, AUDIT_ACTIONS.userCreated);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ userId: user.id, entity: 'user', entityId: user.id });
	});

	it('password_ok and login.success: a full login writes one of each, with a keyed IP hash', async () => {
		const { email, secret, user } = await seedUser(a.ctx, { totp: true });
		const token = await pending(email);
		expect(count(AUDIT_ACTIONS.passwordOk)).toBe(1);
		expect(count(AUDIT_ACTIONS.loginSuccess)).toBe(0);

		await secondFactorStep(a.ctx, {
			presentedToken: token,
			code: currentCode(secret!, a.clock),
			client: client(IP)
		});
		expect(count(AUDIT_ACTIONS.loginSuccess)).toBe(1);
		const row = auditRows(a.ctx, AUDIT_ACTIONS.loginSuccess)[0];
		expect(row.userId).toBe(user.id);
		expect(row.ipHash).toBe(hashIp(a.ctx.config, IP));
		expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('password failure: one row, with the user id when the account exists', async () => {
		const { email, user } = await seedUser(a.ctx, { totp: true });
		await passwordStep(a.ctx, {
			email,
			password: 'a wrong password!',
			presentedToken: undefined,
			client: client(IP)
		});
		const rows = auditRows(a.ctx, AUDIT_ACTIONS.passwordFailed);
		expect(rows).toHaveLength(1);
		expect(rows[0].userId).toBe(user.id);
	});

	it('second-factor failure: one row per wrong code', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const wrong = currentCode(secret!, a.clock) === '000000' ? '000001' : '000000';
		await secondFactorStep(a.ctx, {
			presentedToken: await pending(email),
			code: wrong,
			client: client(IP)
		});
		expect(count(AUDIT_ACTIONS.secondFactorFailed)).toBe(1);
	});

	it('rate-limited attempt: one row for a refusal', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) {
			await passwordStep(a.ctx, {
				email,
				password: 'a wrong password!',
				presentedToken: undefined,
				client: client(`198.51.100.${i + 1}`)
			});
		}
		await passwordStep(a.ctx, {
			email,
			password: DEFAULT_PASSWORD,
			presentedToken: undefined,
			client: client(IP)
		});
		expect(count(AUDIT_ACTIONS.rateLimited)).toBe(1);
	});

	it('recovery-code use: one auth.recovery_code.used row', async () => {
		const { email, recoveryCodes } = await seedUser(a.ctx, { totp: true });
		await secondFactorStep(a.ctx, {
			presentedToken: await pending(email),
			code: recoveryCodes![0],
			client: client(IP)
		});
		expect(count(AUDIT_ACTIONS.recoveryCodeUsed)).toBe(1);
	});

	it('logout: one row when a session existed, none otherwise', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const result = await secondFactorStep(a.ctx, {
			presentedToken: await pending(email),
			code: currentCode(secret!, a.clock),
			client: client(IP)
		});
		const token = result.ok ? result.session.token : undefined;
		logout(a.ctx, { token, client: client(IP) });
		logout(a.ctx, { token, client: client(IP) });
		logout(a.ctx, { token: undefined, client: client(IP) });
		expect(count(AUDIT_ACTIONS.logout)).toBe(1);
	});

	it('session revoke: one row per revoke action', async () => {
		const { email, secret, user } = await seedUser(a.ctx, { totp: true });
		const first = await secondFactorStep(a.ctx, {
			presentedToken: await pending(email),
			code: currentCode(secret!, a.clock),
			client: client(IP)
		});
		a.clock.advance(60_000);
		const second = await secondFactorStep(a.ctx, {
			presentedToken: await pending(email),
			code: currentCode(secret!, a.clock),
			client: client(IP)
		});
		const firstId = resolveSession(a.ctx, first.ok ? first.session.token : undefined).session!.id;
		const secondId = resolveSession(a.ctx, second.ok ? second.session.token : undefined).session!
			.id;

		revokeSessionFor(a.ctx, {
			userId: user.id,
			sessionId: firstId,
			ipHash: hashIp(a.ctx.config, IP)
		});
		expect(count(AUDIT_ACTIONS.sessionRevoked)).toBe(1);
		revokeOthersFor(a.ctx, { userId: user.id, keepSessionId: secondId, ipHash: null });
		// nothing left to revoke: no new row
		expect(count(AUDIT_ACTIONS.sessionRevoked)).toBe(1);
	});

	it('TOTP enrolment and recovery-code regeneration: one row each', async () => {
		const { email } = await seedUser(a.ctx);
		const token = await pending(email);
		const resolved = resolveSession(a.ctx, token);
		const offer = beginEnrolment(a.ctx, resolved.user!);
		const enrolled = await confirmEnrolment(a.ctx, {
			user: resolved.user!,
			presentedToken: token,
			code: totpCode(offer.secret, a.clock().getTime()),
			client: client(IP)
		});
		expect(enrolled.ok).toBe(true);
		expect(count(AUDIT_ACTIONS.totpEnrolled)).toBe(1);

		a.clock.advance(30_000);
		const regenerated = await regenerateRecoveryCodes(a.ctx, {
			user: resolved.user!,
			code: totpCode(offer.secret, a.clock().getTime()),
			client: client(IP)
		});
		expect(regenerated.ok).toBe(true);
		expect(count(AUDIT_ACTIONS.recoveryCodesRegenerated)).toBe(1);
	});
});

describe('no secrets in the audit log', () => {
	it('holds no password, TOTP code, recovery code, token, secret or raw email or IP', async () => {
		const { email, secret, recoveryCodes } = await seedUser(a.ctx, { totp: true });
		const code = currentCode(secret!, a.clock);
		const token = await pending(email);
		await passwordStep(a.ctx, {
			email,
			password: 'a wrong password!',
			presentedToken: undefined,
			client: client(IP)
		});
		const result = await secondFactorStep(a.ctx, {
			presentedToken: token,
			code,
			client: client(IP)
		});
		await secondFactorStep(a.ctx, {
			presentedToken: await pending(email),
			code: recoveryCodes![0],
			client: client(IP)
		});

		const dump = JSON.stringify(auditRows(a.ctx));
		const forbidden = [
			DEFAULT_PASSWORD,
			'a wrong password!',
			code,
			secret!,
			recoveryCodes![0],
			token,
			result.ok ? result.session.token : 'x',
			email,
			IP
		];
		for (const value of forbidden) expect(dump, value).not.toContain(value);
	});

	it('refuses a detail key outside the whitelist', () => {
		expect(AUDIT_DETAIL_KEYS).toEqual([
			'reason',
			'session_id',
			'target_session_id',
			'scope',
			'count'
		]);
		expect(() =>
			writeAudit(a.ctx.db, a.clock(), {
				action: AUDIT_ACTIONS.logout,
				// @ts-expect-error a key that is not allowed
				detail: { password: 'hunter2' }
			})
		).toThrow(/not allowed/);
		expect(count(AUDIT_ACTIONS.logout)).toBe(0);
	});

	it('refuses an over-long detail value', () => {
		expect(() =>
			writeAudit(a.ctx.db, a.clock(), {
				action: AUDIT_ACTIONS.logout,
				detail: { reason: 'x'.repeat(201) }
			})
		).toThrow(/too long/);
	});

	it('keeps the IP hash keyed: another APP_SECRET gives another hash, and the text is not recoverable from it', () => {
		const hash = hashIp(a.ctx.config, IP);
		expect(hash).not.toContain(IP);
		expect(hashIp(testConfig({ secret: 'another-app-secret-0123456789abcdef-xyz' }), IP)).not.toBe(
			hash
		);
		expect(hashIp(a.ctx.config, null)).toBe(hashIp(a.ctx.config, '  '));
		expect(hashIp(a.ctx.config, IP)).toBe(hash);
	});
});

describe('the bulk edit action', () => {
	it('is an audit action with a count and nothing else in its detail', () => {
		expect(AUDIT_ACTIONS.matchBulkEdit).toBe('match.bulk_edit');
		expect(AUDIT_ACTIONS.matchCompetitionSplit).toBe('match.competition_split');
		writeAudit(a.ctx.db, a.clock(), {
			action: AUDIT_ACTIONS.matchBulkEdit,
			entity: 'match',
			detail: { count: 3 }
		});
		const [row] = auditRows(a.ctx, AUDIT_ACTIONS.matchBulkEdit);
		expect(JSON.parse(String(row.detailJson))).toEqual({ count: 3 });
	});
});

describe('the append-only triggers are untouched', () => {
	it('still rejects UPDATE and DELETE on audit_log rows written by the auth code', async () => {
		await seedUser(a.ctx);
		const id = auditRows(a.ctx)[0].id;
		expectConstraint(
			() => a.t.sqlite.prepare('UPDATE audit_log SET action = ? WHERE id = ?').run('x', id),
			TRIGGER
		);
		expectConstraint(
			() => a.t.sqlite.prepare('DELETE FROM audit_log WHERE id = ?').run(id),
			TRIGGER
		);
		expect(
			a.t.sqlite
				.prepare(
					"SELECT count(*) AS n FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_log'"
				)
				.get()
		).toEqual({ n: 3 });
	});
});
