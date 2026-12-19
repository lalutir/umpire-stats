import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	beginEnrolment,
	confirmEnrolment,
	countUsableRecoveryCodes,
	EnrolmentError,
	regenerateRecoveryCodes
} from '../../src/lib/server/auth/enrolment';
import { logout, passwordStep, secondFactorStep } from '../../src/lib/server/auth/login';
import { formatRecoveryCode, hashRecoveryCode } from '../../src/lib/server/auth/recovery';
import { PENDING_LIFETIME_MS, newToken, resolveSession } from '../../src/lib/server/auth/session';
import { encryptSecret, generateTotpSecret, totpCode } from '../../src/lib/server/auth/totp';
import { claimTotpStep, getLiveUser } from '../../src/lib/server/auth/users';
import { createAuthContext } from '../../src/lib/server/auth/context';
import { recoveryCode, session, user } from '../../src/lib/server/db/schema';
import {
	auditRows,
	client,
	createTestAuth,
	currentCode,
	DEFAULT_PASSWORD,
	levelOf,
	liveSessionCount,
	seedUser,
	testConfig,
	type TestAuth
} from '../helpers/auth';

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth();
});
afterEach(() => a.close());

const password = (email: string, pw = DEFAULT_PASSWORD, presentedToken?: string, ip?: string) =>
	passwordStep(a.ctx, { email, password: pw, presentedToken, client: client(ip) });
const second = (token: string | undefined, code: string, ip?: string) =>
	secondFactorStep(a.ctx, { presentedToken: token, code, client: client(ip) });

/** Password step that must succeed; returns the pending token. */
async function pendingFor(email: string, presentedToken?: string): Promise<string> {
	const result = await password(email, DEFAULT_PASSWORD, presentedToken);
	if (!result.ok) throw new Error('password step failed');
	return result.session.token;
}

describe('password step', () => {
	it('gives a PENDING session (15 minutes) for a user with TOTP, never a long-lived one', async () => {
		const { email, user: row } = await seedUser(a.ctx, { totp: true });
		const result = await password(email);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.next).toBe('second_factor');
		expect(result.session.state).toBe('pending');
		expect(result.session.maxAgeSeconds).toBe(PENDING_LIFETIME_MS / 1000);

		const stored = a.ctx.db.select().from(session).where(eq(session.userId, row.id)).get()!;
		expect(stored.state).toBe('pending');
		expect(Date.parse(stored.absoluteExpiresAt) - Date.parse(stored.createdAt)).toBe(
			PENDING_LIFETIME_MS
		);
		expect(levelOf(a.ctx, result.session.token)).toBe('pending');
	});

	it('also gives a pending session to a user without TOTP, and that one is limited to enrolment', async () => {
		const { email } = await seedUser(a.ctx);
		const result = await password(email);
		expect(result.ok && result.next).toBe('enrol');
		expect(levelOf(a.ctx, result.ok ? result.session.token : undefined)).toBe('enrol');
	});

	it('writes one password_ok row on success and no login.success yet', async () => {
		const { email, user: row } = await seedUser(a.ctx, { totp: true });
		await password(email);
		const ok = auditRows(a.ctx, 'auth.login.password_ok');
		expect(ok).toHaveLength(1);
		expect(ok[0]).toMatchObject({ userId: row.id, entity: 'login' });
		expect(auditRows(a.ctx, 'auth.login.success')).toEqual([]);
	});

	it('accepts the email in any case and with spaces around it', async () => {
		const { email } = await seedUser(a.ctx, { email: 'owner@example.test', totp: true });
		expect((await password(` ${email.toUpperCase()} `)).ok).toBe(true);
	});

	it('answers unknown email, wrong password and wrong password for a real account identically', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const unknown = await password('ghost@example.test', 'whatever password 1');
		const wrong = await password(email, 'whatever password 1');
		expect(unknown).toEqual({ ok: false });
		expect(wrong).toEqual(unknown);
		expect(Object.keys(unknown)).toEqual(['ok']);
	});

	it('records a password_failed row with the user id only when the account exists', async () => {
		const { email, user: row } = await seedUser(a.ctx, { totp: true });
		await password('ghost@example.test', 'whatever password 1');
		await password(email, 'whatever password 1');
		const rows = auditRows(a.ctx, 'auth.login.password_failed');
		expect(rows.map((r) => r.userId).sort()).toEqual([null, row.id].sort());
	});

	it('never adopts a token the client presents: it is revoked and a new one is issued', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const planted = newToken();
		const result = await password(email, DEFAULT_PASSWORD, planted);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.session.token).not.toBe(planted);
		expect(levelOf(a.ctx, planted)).toBe('anonymous');
	});

	it('revokes a previously live session that is presented again', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const full = await second(pending, currentCode(secret!, a.clock));
		expect(full.ok).toBe(true);
		const token = full.ok ? full.session.token : undefined;
		expect(levelOf(a.ctx, token)).toBe('full');

		await password(email, DEFAULT_PASSWORD, token);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
	});

	it('does not touch a soft-deleted user', async () => {
		const { email, user: row } = await seedUser(a.ctx, { totp: true });
		a.ctx.db.update(user).set({ deletedAt: a.clock.iso() }).where(eq(user.id, row.id)).run();
		expect(await password(email)).toEqual({ ok: false });
	});
});

describe('second factor: TOTP', () => {
	it('turns a pending session into an ACTIVE one and the pending token dies (fixation)', async () => {
		const { email, secret, user: row } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		a.clock.advance(5000);

		const result = await second(pending, currentCode(secret!, a.clock));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.session.token).not.toBe(pending);
		expect(result.session.state).toBe('active');
		expect(levelOf(a.ctx, pending)).toBe('anonymous');
		expect(levelOf(a.ctx, result.session.token)).toBe('full');

		const fresh = getLiveUser(a.ctx.db, row.id)!;
		expect(fresh.lastLoginAt).toBe(a.clock.iso());
		expect(fresh.totpLastStep).toBe(Math.floor(a.clock().getTime() / 30_000));
		expect(auditRows(a.ctx, 'auth.login.success')).toHaveLength(1);
	});

	it('accepts a code one step old or one step ahead, and rejects two steps away', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		expect((await second(await pendingFor(email), currentCode(secret!, a.clock, -1))).ok).toBe(
			true
		);
		a.clock.advance(120_000);
		expect((await second(await pendingFor(email), currentCode(secret!, a.clock, 1))).ok).toBe(true);
		a.clock.advance(120_000);
		expect((await second(await pendingFor(email), currentCode(secret!, a.clock, 2))).ok).toBe(
			false
		);
		expect((await second(await pendingFor(email), currentCode(secret!, a.clock, -2))).ok).toBe(
			false
		);
	});

	it('rejects the same code a second time (replay) and audits the failure', async () => {
		const { email, secret, user: row } = await seedUser(a.ctx, { totp: true });
		const code = currentCode(secret!, a.clock);
		expect((await second(await pendingFor(email), code)).ok).toBe(true);

		const replay = await second(await pendingFor(email), code);
		expect(replay).toEqual({ ok: false, reason: 'invalid' });
		const failed = auditRows(a.ctx, 'auth.login.second_factor_failed');
		expect(failed).toHaveLength(1);
		expect(failed[0].userId).toBe(row.id);
	});

	it('rejects a code from an earlier step once a later one was used', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const older = currentCode(secret!, a.clock, -1);
		expect((await second(await pendingFor(email), currentCode(secret!, a.clock))).ok).toBe(true);
		expect((await second(await pendingFor(email), older)).ok).toBe(false);
	});

	it('lets exactly one of two parallel requests with the same code win', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const first = await pendingFor(email);
		const other = await pendingFor(email);
		const code = currentCode(secret!, a.clock);
		const results = await Promise.all([second(first, code), second(other, code)]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
	});

	it('claimTotpStep is a compare-and-set: the same or an older step is refused', async () => {
		const { user: row } = await seedUser(a.ctx, { totp: true });
		const now = a.clock();
		expect(claimTotpStep(a.ctx.db, row.id, 100, now)).toBe(true);
		expect(claimTotpStep(a.ctx.db, row.id, 100, now)).toBe(false);
		expect(claimTotpStep(a.ctx.db, row.id, 99, now)).toBe(false);
		expect(claimTotpStep(a.ctx.db, row.id, 101, now)).toBe(true);
	});

	it('refuses without a pending session: anonymous, unknown token and an already full session', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const code = currentCode(secret!, a.clock);
		expect(await second(undefined, code)).toEqual({ ok: false, reason: 'no_session' });
		expect(await second(newToken(), code)).toEqual({ ok: false, reason: 'no_session' });
		const full = await second(await pendingFor(email), code);
		a.clock.advance(60_000);
		const token = full.ok ? full.session.token : undefined;
		expect(await second(token, currentCode(secret!, a.clock))).toEqual({
			ok: false,
			reason: 'no_session'
		});
	});

	it('a user with TOTP cannot get past the password with a pending session alone', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		expect(levelOf(a.ctx, await pendingFor(email))).toBe('pending');
	});

	it.each(['', '12345', '1234567', 'abcdef', '12 34'])(
		'rejects the malformed code %j',
		async (code) => {
			const { email } = await seedUser(a.ctx, { totp: true });
			expect((await second(await pendingFor(email), code)).ok).toBe(false);
		}
	);

	it('accepts a code typed with a space in the middle', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const code = currentCode(secret!, a.clock);
		expect((await second(await pendingFor(email), `${code.slice(0, 3)} ${code.slice(3)}`)).ok).toBe(
			true
		);
	});

	it('fails closed when APP_SECRET changed: the stored secret no longer decrypts', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const rotated = createAuthContext({
			db: a.ctx.db,
			config: testConfig({ secret: 'a-different-app-secret-0123456789abcdef-xyz' }),
			now: a.clock
		});
		const result = await secondFactorStep(rotated, {
			presentedToken: pending,
			code: currentCode(secret!, a.clock),
			client: client()
		});
		expect(result).toEqual({ ok: false, reason: 'invalid' });
		expect(auditRows(a.ctx, 'auth.login.success')).toEqual([]);
		expect(auditRows(a.ctx, 'auth.login.second_factor_failed')).toHaveLength(1);
	});

	it('fails closed when the stored ciphertext was tampered with', async () => {
		const { email, secret, user: row } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		const stored = getLiveUser(a.ctx.db, row.id)!.totpSecretEncrypted!;
		const flipped = stored.slice(0, -2) + (stored.endsWith('AA') ? 'BB' : 'AA');
		a.ctx.db.update(user).set({ totpSecretEncrypted: flipped }).where(eq(user.id, row.id)).run();
		expect((await second(pending, currentCode(secret!, a.clock))).ok).toBe(false);
	});

	it('stores the TOTP secret as ciphertext that does not contain the base32 secret', async () => {
		const { secret, user: row } = await seedUser(a.ctx, { totp: true });
		const stored = getLiveUser(a.ctx.db, row.id)!.totpSecretEncrypted!;
		expect(stored.startsWith('v1:')).toBe(true);
		expect(stored).not.toContain(secret!);
	});
});

describe('second factor: recovery codes', () => {
	it('works exactly once, marks the code used (not deleted) and audits it', async () => {
		const { email, recoveryCodes, user: row } = await seedUser(a.ctx, { totp: true });
		const code = formatRecoveryCode(recoveryCodes![0]);

		const first = await second(await pendingFor(email), code);
		expect(first.ok).toBe(true);
		expect(levelOf(a.ctx, first.ok ? first.session.token : undefined)).toBe('full');

		const rows = a.ctx.db.select().from(recoveryCode).where(eq(recoveryCode.userId, row.id)).all();
		expect(rows).toHaveLength(10);
		const used = rows.filter((r) => r.usedAt !== null);
		expect(used).toHaveLength(1);
		expect(used[0].deletedAt).toBeNull();
		expect(used[0].codeHash).toBe(hashRecoveryCode(a.ctx.config, recoveryCodes![0]));
		expect(auditRows(a.ctx, 'auth.recovery_code.used')).toHaveLength(1);
		expect(auditRows(a.ctx, 'auth.login.success')).toHaveLength(1);

		const again = await second(await pendingFor(email), code);
		expect(again).toEqual({ ok: false, reason: 'invalid' });
		expect(auditRows(a.ctx, 'auth.login.second_factor_failed')).toHaveLength(1);
	});

	it('accepts the code in lower case, without the dash, and with spaces', async () => {
		const { email, recoveryCodes } = await seedUser(a.ctx, { totp: true });
		const [c0, c1, c2] = recoveryCodes!;
		expect((await second(await pendingFor(email), c0.toLowerCase())).ok).toBe(true);
		expect((await second(await pendingFor(email), formatRecoveryCode(c1).toLowerCase())).ok).toBe(
			true
		);
		expect((await second(await pendingFor(email), `${c2.slice(0, 5)} ${c2.slice(5)}`)).ok).toBe(
			true
		);
	});

	it('rejects a code that was never issued, and counts it as a failed second factor', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		expect((await second(await pendingFor(email), 'AAAAA-BBBBB')).ok).toBe(false);
		expect(auditRows(a.ctx, 'auth.login.second_factor_failed')).toHaveLength(1);
	});

	it('is stored as hashes only: the plaintext codes are not in the database', async () => {
		const { recoveryCodes } = await seedUser(a.ctx, { totp: true });
		const dump = JSON.stringify(a.t.sqlite.prepare('SELECT * FROM recovery_code').all());
		for (const code of recoveryCodes!) {
			expect(dump).not.toContain(code);
			expect(dump).not.toContain(formatRecoveryCode(code));
		}
		expect(recoveryCodes).toHaveLength(10);
	});

	it('does not work for another user', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const other = await seedUser(a.ctx, { totp: true });
		const result = await second(await pendingFor(other.email), owner.recoveryCodes![0]);
		expect(result.ok).toBe(false);
	});
});

describe('logout', () => {
	it('revokes the session, audits once, and is idempotent', async () => {
		const { email, secret, user: row } = await seedUser(a.ctx, { totp: true });
		const full = await second(await pendingFor(email), currentCode(secret!, a.clock));
		const token = full.ok ? full.session.token : undefined;

		expect(logout(a.ctx, { token, client: client() })).toBe(true);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
		expect(logout(a.ctx, { token, client: client() })).toBe(false);
		const rows = auditRows(a.ctx, 'auth.logout');
		expect(rows).toHaveLength(1);
		expect(rows[0].userId).toBe(row.id);
		expect(liveSessionCount(a.ctx, row.id)).toBe(0);
	});

	it('works from a pending session and writes nothing without a session', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const pending = await pendingFor(email);
		expect(logout(a.ctx, { token: pending, client: client() })).toBe(true);
		expect(levelOf(a.ctx, pending)).toBe('anonymous');
		expect(logout(a.ctx, { token: undefined, client: client() })).toBe(false);
		expect(logout(a.ctx, { token: newToken(), client: client() })).toBe(false);
		expect(auditRows(a.ctx, 'auth.logout')).toHaveLength(1);
	});
});

describe('forced TOTP enrolment', () => {
	async function enrolSetup() {
		const seeded = await seedUser(a.ctx);
		const token = await pendingFor(seeded.email);
		const resolved = resolveSession(a.ctx, token);
		expect(resolved.level).toBe('enrol');
		return { ...seeded, token, sessionUser: resolved.user! };
	}

	it('shows a secret, the same one on every reload, stored only as ciphertext', async () => {
		const { sessionUser, user: row } = await enrolSetup();
		const first = beginEnrolment(a.ctx, sessionUser);
		const again = beginEnrolment(a.ctx, sessionUser);
		expect(first.secret).toMatch(/^[A-Z2-7]{32}$/);
		expect(again.secret).toBe(first.secret);
		expect(first.grouped).toBe(first.secret.match(/.{4}/g)!.join(' '));
		expect(first.uri.startsWith('otpauth://totp/')).toBe(true);
		expect(first.uri).toContain(first.secret);

		const stored = getLiveUser(a.ctx.db, row.id)!;
		expect(stored.totpEnabled).toBe(0);
		expect(stored.totpSecretEncrypted).not.toContain(first.secret);
	});

	it('replaces an unconfirmed secret that cannot be decrypted any more', async () => {
		const { sessionUser, user: row } = await enrolSetup();
		const old = encryptSecret(
			generateTotpSecret(),
			row.id,
			testConfig({ secret: 'old-secret-0123456789abcdef-0123456789' }).key('totp-secret-v1')
		);
		a.ctx.db.update(user).set({ totpSecretEncrypted: old }).where(eq(user.id, row.id)).run();
		const offer = beginEnrolment(a.ctx, sessionUser);
		expect(offer.secret).toMatch(/^[A-Z2-7]{32}$/);
		expect(beginEnrolment(a.ctx, sessionUser).secret).toBe(offer.secret);
	});

	it('refuses to start again once TOTP is enabled', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const resolved = resolveSession(a.ctx, await pendingFor(email));
		expect(() => beginEnrolment(a.ctx, resolved.user!)).toThrow(EnrolmentError);
	});

	it('confirms with a code: enables TOTP, creates 10 hashed recovery codes, rotates the session', async () => {
		const { token, sessionUser, user: row } = await enrolSetup();
		const offer = beginEnrolment(a.ctx, sessionUser);
		const code = totpCode(offer.secret, a.clock().getTime());

		const result = await confirmEnrolment(a.ctx, {
			user: sessionUser,
			presentedToken: token,
			code,
			client: client()
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.recoveryCodes).toHaveLength(10);
		for (const shown of result.recoveryCodes) expect(shown).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
		const dump = JSON.stringify(a.t.sqlite.prepare('SELECT * FROM recovery_code').all());
		for (const shown of result.recoveryCodes) expect(dump).not.toContain(shown.replace('-', ''));
		expect(countUsableRecoveryCodes(a.ctx, row.id)).toBe(10);

		expect(getLiveUser(a.ctx.db, row.id)!.totpEnabled).toBe(1);
		// fixation: the pending token dies, the new one is a full session
		expect(result.session.token).not.toBe(token);
		expect(levelOf(a.ctx, token)).toBe('anonymous');
		expect(levelOf(a.ctx, result.session.token)).toBe('full');

		expect(auditRows(a.ctx, 'auth.totp.enrolled')).toHaveLength(1);
		expect(auditRows(a.ctx, 'auth.login.success')).toHaveLength(1);
		expect(getLiveUser(a.ctx.db, row.id)!.lastLoginAt).toBe(a.clock.iso());
	});

	it('refuses a wrong code, counts it as a failure and changes nothing', async () => {
		const { token, sessionUser, user: row } = await enrolSetup();
		const offer = beginEnrolment(a.ctx, sessionUser);
		const good = totpCode(offer.secret, a.clock().getTime());
		const wrong = good === '000000' ? '000001' : '000000';

		const result = await confirmEnrolment(a.ctx, {
			user: sessionUser,
			presentedToken: token,
			code: wrong,
			client: client()
		});
		expect(result).toEqual({ ok: false });
		expect(getLiveUser(a.ctx.db, row.id)!.totpEnabled).toBe(0);
		expect(countUsableRecoveryCodes(a.ctx, row.id)).toBe(0);
		expect(levelOf(a.ctx, token)).toBe('enrol');
		expect(auditRows(a.ctx, 'auth.login.second_factor_failed')).toHaveLength(1);
	});

	it('locks out repeated wrong codes, and then also refuses the right one', async () => {
		const { token, sessionUser } = await enrolSetup();
		const offer = beginEnrolment(a.ctx, sessionUser);
		const good = totpCode(offer.secret, a.clock().getTime());
		const wrong = good === '000000' ? '000001' : '000000';
		for (let i = 0; i < 5; i += 1) {
			await confirmEnrolment(a.ctx, {
				user: sessionUser,
				presentedToken: token,
				code: wrong,
				client: client()
			});
		}
		const refused = await confirmEnrolment(a.ctx, {
			user: sessionUser,
			presentedToken: token,
			code: good,
			client: client()
		});
		expect(refused).toEqual({ ok: false });
	});
});

describe('recovery code regeneration', () => {
	async function fullSession() {
		const seeded = await seedUser(a.ctx, { totp: true });
		const result = await second(
			await pendingFor(seeded.email),
			currentCode(seeded.secret!, a.clock)
		);
		const token = result.ok ? result.session.token : undefined;
		const resolved = resolveSession(a.ctx, token);
		expect(resolved.level).toBe('full');
		return { ...seeded, token: token!, sessionUser: resolved.user! };
	}

	it('needs a valid current TOTP code: a wrong one changes nothing and is audited as a failure', async () => {
		const { sessionUser, user: row } = await fullSession();
		a.clock.advance(30_000);
		const result = await regenerateRecoveryCodes(a.ctx, {
			user: sessionUser,
			code: '000000',
			client: client()
		});
		expect(result).toEqual({ ok: false });
		expect(countUsableRecoveryCodes(a.ctx, row.id)).toBe(10);
		expect(auditRows(a.ctx, 'auth.recovery_codes.regenerated')).toEqual([]);
		expect(auditRows(a.ctx, 'auth.login.second_factor_failed').length).toBeGreaterThanOrEqual(1);
	});

	it('replaces the set: old codes stop working and stay as soft-deleted rows, new codes work', async () => {
		const { sessionUser, secret, email, recoveryCodes, user: row } = await fullSession();
		a.clock.advance(30_000); // the login consumed this step's code
		const result = await regenerateRecoveryCodes(a.ctx, {
			user: sessionUser,
			code: currentCode(secret!, a.clock),
			client: client()
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.recoveryCodes).toHaveLength(10);

		const rows = a.ctx.db.select().from(recoveryCode).where(eq(recoveryCode.userId, row.id)).all();
		expect(rows).toHaveLength(20);
		expect(rows.filter((r) => r.deletedAt !== null)).toHaveLength(10);
		expect(
			a.ctx.db
				.select()
				.from(recoveryCode)
				.where(and(eq(recoveryCode.userId, row.id), isNull(recoveryCode.deletedAt)))
				.all()
		).toHaveLength(10);
		expect(auditRows(a.ctx, 'auth.recovery_codes.regenerated')).toHaveLength(1);

		expect((await second(await pendingFor(email), recoveryCodes![0])).ok).toBe(false);
		expect((await second(await pendingFor(email), result.recoveryCodes[0])).ok).toBe(true);
	});

	it('cannot reuse the TOTP code that was just spent on logging in', async () => {
		const { sessionUser, secret } = await fullSession();
		const result = await regenerateRecoveryCodes(a.ctx, {
			user: sessionUser,
			code: currentCode(secret!, a.clock),
			client: client()
		});
		expect(result).toEqual({ ok: false });
	});
});
