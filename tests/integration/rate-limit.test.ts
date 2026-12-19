import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS, LOCKOUT_FAILURE_ACTIONS } from '../../src/lib/server/auth/audit';
import { passwordStep, secondFactorStep } from '../../src/lib/server/auth/login';
import * as password from '../../src/lib/server/auth/password';
import {
	checkLockout,
	createLoginGate,
	evaluateLockout,
	lockoutDelayMs,
	LOCKOUT_CAP_MS,
	recordRateLimited
} from '../../src/lib/server/auth/rate-limit';
import { accountKey } from '../../src/lib/server/auth/users';
import { hashIp } from '../../src/lib/server/auth/audit';
import { user } from '../../src/lib/server/db/schema';
import {
	auditRows,
	client,
	createTestAuth,
	currentCode,
	DEFAULT_PASSWORD,
	MINUTE,
	seedUser,
	type TestAuth
} from '../helpers/auth';

// Count the argon2 verifies: the login step must run exactly one per admitted attempt.
vi.mock('../../src/lib/server/auth/password', async (importOriginal) => {
	const original = await importOriginal<typeof import('../../src/lib/server/auth/password')>();
	return { ...original, verifyPassword: vi.fn(original.verifyPassword) };
});
const verifyPassword = vi.mocked(password.verifyPassword);

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth();
	verifyPassword.mockClear();
});
afterEach(() => a.close());

const attempt = (email: string, pw: string, ip = '203.0.113.10') =>
	passwordStep(a.ctx, { email, password: pw, presentedToken: undefined, client: client(ip) });
const failures = () =>
	auditRows(a.ctx).filter((row) =>
		(LOCKOUT_FAILURE_ACTIONS as readonly string[]).includes(row.action)
	);

describe('evaluateLockout (pure)', () => {
	const at = (seconds: number) => new Date(Date.UTC(2026, 8, 12, 10, 0, seconds)).toISOString();
	const times = (n: number) => Array.from({ length: n }, (_, i) => at(i));

	it('never locks below five failures', () => {
		for (const n of [0, 1, 4]) {
			expect(evaluateLockout(times(n), new Date(at(n)))).toMatchObject({
				locked: false,
				until: null,
				failures: n
			});
		}
	});

	it('locks after the fifth failure until last failure + 30 s', () => {
		const state = evaluateLockout(times(5), new Date(at(4)));
		expect(state.locked).toBe(true);
		expect(state.until?.toISOString()).toBe(at(4 + 30));
		expect(evaluateLockout(times(5), new Date(at(4 + 29))).locked).toBe(true);
		expect(evaluateLockout(times(5), new Date(at(4 + 30))).locked).toBe(false);
	});

	it('doubles the delay with every further failure and caps it at 15 minutes', () => {
		expect([5, 6, 7, 8, 9, 10, 11, 12, 30].map((n) => lockoutDelayMs(n))).toEqual([
			30_000,
			60_000,
			120_000,
			240_000,
			480_000,
			LOCKOUT_CAP_MS,
			LOCKOUT_CAP_MS,
			LOCKOUT_CAP_MS,
			LOCKOUT_CAP_MS
		]);
		expect(LOCKOUT_CAP_MS).toBe(15 * 60_000);
		expect(lockoutDelayMs(4)).toBe(0);
	});
});

describe('what counts as a failure', () => {
	it('is exactly the password and second-factor failures; refusals and password_ok never count', () => {
		expect([...LOCKOUT_FAILURE_ACTIONS]).toEqual([
			'auth.login.password_failed',
			'auth.login.second_factor_failed'
		]);
		expect(LOCKOUT_FAILURE_ACTIONS).not.toContain(AUDIT_ACTIONS.rateLimited);
		expect(LOCKOUT_FAILURE_ACTIONS).not.toContain(AUDIT_ACTIONS.passwordOk);
		expect(LOCKOUT_FAILURE_ACTIONS).not.toContain(AUDIT_ACTIONS.loginSuccess);
	});
});

describe('lockout per account (from any IP address)', () => {
	it('refuses even the correct password after 5 failures from different addresses', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) {
			a.clock.advance(1000);
			expect(await attempt(email, 'wrong password!', `198.51.100.${i + 1}`)).toEqual({ ok: false });
		}
		// a sixth address, the right password: still refused
		const refused = await attempt(email, DEFAULT_PASSWORD, '198.51.100.99');
		expect(refused).toEqual({ ok: false });
		expect(auditRows(a.ctx, 'auth.login.password_ok')).toEqual([]);
	});

	it('lets the right password in once the delay has passed, and that resets the counter', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 1}`);
		expect((await attempt(email, DEFAULT_PASSWORD, '198.51.100.50')).ok).toBe(false);

		a.clock.advance(29_000);
		expect((await attempt(email, DEFAULT_PASSWORD, '198.51.100.50')).ok).toBe(false);
		a.clock.advance(2000);
		expect((await attempt(email, DEFAULT_PASSWORD, '198.51.100.50')).ok).toBe(true);
	});

	it('resets the account counter on a successful login, so the next failures start from zero', async () => {
		const seeded = await seedUser(a.ctx, { totp: true });
		const { email } = seeded;
		for (let i = 0; i < 4; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 1}`);
		const pwd = await attempt(email, DEFAULT_PASSWORD, '198.51.100.60');
		expect(pwd.ok).toBe(true);
		// password_ok alone does not reset: a full login (second factor) does
		const token = pwd.ok ? pwd.session.token : undefined;
		a.clock.advance(1000);
		const second = await secondFactorStep(a.ctx, {
			presentedToken: token,
			code: currentCode(seeded.secret!, a.clock),
			client: client('198.51.100.60')
		});
		expect(second.ok).toBe(true);

		for (let i = 0; i < 4; i += 1) {
			a.clock.advance(1000);
			await attempt(email, 'wrong password!', `198.51.100.${i + 70}`);
		}
		expect(
			checkLockout(a.ctx, {
				accountKey: accountKey(a.ctx.config, email),
				ipHash: hashIp(a.ctx.config, '198.51.100.200')
			}).locked
		).toBe(false);
		expect((await attempt(email, DEFAULT_PASSWORD, '198.51.100.201')).ok).toBe(true);
	});

	it('does not reset on password_ok: second-factor failures after a correct password keep counting', async () => {
		const { email, secret } = await seedUser(a.ctx, { totp: true });
		for (let round = 0; round < 5; round += 1) {
			a.clock.advance(1000);
			const first = await attempt(email, DEFAULT_PASSWORD, `198.51.100.${round + 1}`);
			if (!first.ok) break; // locked part-way: that is the point
			await secondFactorStep(a.ctx, {
				presentedToken: first.session.token,
				code: '000000' === currentCode(secret!, a.clock) ? '000001' : '000000',
				client: client(`198.51.100.${round + 1}`)
			});
		}
		const key = accountKey(a.ctx.config, email);
		expect(
			checkLockout(a.ctx, { accountKey: key, ipHash: hashIp(a.ctx.config, '198.51.100.250') })
				.locked
		).toBe(true);
		expect(await attempt(email, DEFAULT_PASSWORD, '198.51.100.250')).toEqual({ ok: false });
	});
});

describe('lockout per IP address (across accounts)', () => {
	it('refuses everything from an address after 5 failures, also a correct login to another account', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) {
			a.clock.advance(1000);
			await attempt(`nobody${i}@example.test`, 'wrong password!', '192.0.2.77');
		}
		expect(await attempt(owner.email, DEFAULT_PASSWORD, '192.0.2.77')).toEqual({ ok: false });
		// another address is unaffected
		expect((await attempt(owner.email, DEFAULT_PASSWORD, '192.0.2.78')).ok).toBe(true);
	});

	it('forgets old failures: the window is 15 minutes', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1)
			await attempt(`nobody${i}@example.test`, 'wrong password!', '192.0.2.77');
		a.clock.advance(16 * MINUTE);
		expect((await attempt(owner.email, DEFAULT_PASSWORD, '192.0.2.77')).ok).toBe(true);
	});
});

describe('lockout of an unknown email', () => {
	it('locks like a real account and answers with the very same result', async () => {
		const known = await seedUser(a.ctx, { totp: true });
		const results = [];
		for (let i = 0; i < 6; i += 1) {
			a.clock.advance(1000);
			results.push(await attempt('ghost@example.test', 'wrong password!', `198.51.100.${i + 1}`));
		}
		const wrongForKnown = await attempt(known.email, 'wrong password!', '198.51.100.100');
		// all of them: the same value, nothing tells unknown, wrong password and locked apart
		for (const result of [...results, wrongForKnown]) expect(result).toEqual({ ok: false });

		const key = accountKey(a.ctx.config, 'ghost@example.test');
		expect(
			checkLockout(a.ctx, { accountKey: key, ipHash: hashIp(a.ctx.config, '198.51.100.222') })
				.locked
		).toBe(true);
		const rows = failures().filter((row) => row.entityId === key);
		expect(rows).toHaveLength(5);
		for (const row of rows) expect(row.userId).toBeNull();
	});

	it('normalises the address: case and spaces do not give a fresh counter', async () => {
		await seedUser(a.ctx, { email: 'owner@example.test', totp: true });
		for (let i = 0; i < 5; i += 1) {
			await attempt(
				i % 2 ? ' OWNER@example.test ' : 'owner@Example.test',
				'wrong password!',
				`198.51.100.${i + 1}`
			);
		}
		expect(await attempt('owner@example.test', DEFAULT_PASSWORD, '198.51.100.99')).toEqual({
			ok: false
		});
	});
});

describe('backoff grows exponentially up to the cap', () => {
	it('doubles the lock with every failure after the fifth, and never exceeds 15 minutes', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const key = accountKey(a.ctx.config, email);
		const lockFor = () =>
			checkLockout(a.ctx, { accountKey: key, ipHash: hashIp(a.ctx.config, '198.51.100.250') });
		const observed: number[] = [];
		for (let n = 1; n <= 12; n += 1) {
			await attempt(email, 'wrong password!', `198.51.100.${n}`);
			const state = lockFor();
			if (n >= 5) {
				expect(state.locked, `failure ${n}`).toBe(true);
				observed.push(state.until!.getTime() - a.clock().getTime());
				// wait the lock out so the next failure is admitted
				a.clock.advance(state.until!.getTime() - a.clock().getTime());
			} else {
				expect(state.locked, `failure ${n}`).toBe(false);
				a.clock.advance(1000);
			}
		}
		expect(observed).toEqual([
			30_000, 60_000, 120_000, 240_000, 480_000, 900_000, 900_000, 900_000
		]);
	});

	it('does not let refused attempts extend the lock or add failures', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 1}`);
		expect(failures()).toHaveLength(5);
		const key = accountKey(a.ctx.config, email);
		const until = checkLockout(a.ctx, {
			accountKey: key,
			ipHash: hashIp(a.ctx.config, '1.1.1.1')
		}).until;

		for (let i = 0; i < 30; i += 1) await attempt(email, 'wrong password!', '198.51.100.250');
		expect(failures()).toHaveLength(5);
		expect(
			checkLockout(a.ctx, { accountKey: key, ipHash: hashIp(a.ctx.config, '1.1.1.1') }).until
		).toEqual(until);
	});
});

describe('exactly one argon2 verify per attempt', () => {
	it('verifies once for an unknown email, a wrong password, a locked account and a success', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		verifyPassword.mockClear();

		await attempt('ghost@example.test', 'wrong password!', '198.51.100.1');
		expect(verifyPassword).toHaveBeenCalledTimes(1);
		await attempt(email, 'wrong password!', '198.51.100.2');
		expect(verifyPassword).toHaveBeenCalledTimes(2);
		await attempt(email, DEFAULT_PASSWORD, '198.51.100.3');
		expect(verifyPassword).toHaveBeenCalledTimes(3);

		for (let i = 0; i < 5; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 10}`);
		verifyPassword.mockClear();
		// locked: the correct password is refused, and it still costs exactly one verify
		expect(await attempt(email, DEFAULT_PASSWORD, '198.51.100.99')).toEqual({ ok: false });
		expect(verifyPassword).toHaveBeenCalledTimes(1);
		// an unknown email while locked-by-IP-or-not: also one
		expect(await attempt('ghost@example.test', 'x', '198.51.100.98')).toEqual({ ok: false });
		expect(verifyPassword).toHaveBeenCalledTimes(2);
	});

	it('verifies the unknown email against a real argon2id hash (the dummy), not by skipping the work', async () => {
		await attempt('ghost@example.test', 'wrong password!');
		const [storedHash] = verifyPassword.mock.calls[0];
		expect(storedHash).toMatch(/^\$argon2id\$v=19\$m=16,t=1,p=1\$/);
	});
});

describe('parallel burst of guesses', () => {
	it('charges at most 5 failures before the lockout and verifies only the admitted attempts', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		verifyPassword.mockClear();

		// one address for the whole burst, so the four refusals coalesce into one row
		const results = await Promise.all(
			Array.from({ length: 20 }, (_, i) => attempt(email, `wrong password ${i}!`, '198.51.100.7'))
		);

		for (const result of results) expect(result).toEqual({ ok: false });
		// the gate lets in one running attempt plus 8 waiting; the other 11 are refused unworked
		expect(verifyPassword).toHaveBeenCalledTimes(9);
		expect(failures()).toHaveLength(5);
		// the four admitted after the lock were refused with a single, coalesced rate_limited row
		expect(auditRows(a.ctx, 'auth.login.rate_limited')).toHaveLength(1);
	});

	it('cannot be beaten by firing the right password in the same burst', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 1}`);
		const results = await Promise.all(
			Array.from({ length: 5 }, (_, i) => attempt(email, DEFAULT_PASSWORD, `198.51.100.${i + 50}`))
		);
		for (const result of results) expect(result).toEqual({ ok: false });
	});
});

describe('rate_limited audit rows are coalesced', () => {
	async function lockOut() {
		const seeded = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1)
			await attempt(seeded.email, 'wrong password!', `198.51.100.${i + 1}`);
		return seeded;
	}

	it('writes exactly one row for a single refusal', async () => {
		const { email } = await lockOut();
		await attempt(email, DEFAULT_PASSWORD, '198.51.100.99');
		const rows = auditRows(a.ctx, 'auth.login.rate_limited');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ entity: 'login', entityId: accountKey(a.ctx.config, email) });
	});

	it('writes one row per address per minute, however many refusals', async () => {
		const { email } = await lockOut();
		for (let i = 0; i < 10; i += 1) await attempt(email, DEFAULT_PASSWORD, '198.51.100.99');
		expect(auditRows(a.ctx, 'auth.login.rate_limited')).toHaveLength(1);

		await attempt(email, DEFAULT_PASSWORD, '198.51.100.98'); // another address
		expect(auditRows(a.ctx, 'auth.login.rate_limited')).toHaveLength(2);
	});

	it('does not let one locked address add a row per typed email', async () => {
		// The account key hashes whatever was typed, so keying the refusal rows on it would let a
		// locked-out address grow the append-only log by one row per request.
		const lockedAddress = '198.51.100.1';
		for (let i = 0; i < 5; i += 1) {
			await attempt(`guess-${i}@example.test`, 'wrong password!', lockedAddress);
		}
		expect(failures()).toHaveLength(5); // the address is locked now
		expect(auditRows(a.ctx, 'auth.login.rate_limited')).toEqual([]);

		for (let i = 0; i < 25; i += 1) {
			expect(await attempt(`random-${i}@example.test`, 'wrong password!', lockedAddress)).toEqual({
				ok: false
			});
		}
		// one refusal row for the address, not 25; and the refusals added no failure rows
		expect(auditRows(a.ctx, 'auth.login.rate_limited')).toHaveLength(1);
		expect(failures()).toHaveLength(5);
	});

	it('never coalesces failure rows', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 4; i += 1) await attempt(email, 'wrong password!', '198.51.100.1');
		expect(failures()).toHaveLength(4);
	});

	it('recordRateLimited reports whether it wrote a row', async () => {
		const { user, email } = await seedUser(a.ctx, { totp: true });
		const input = {
			accountKey: accountKey(a.ctx.config, email),
			ipHash: hashIp(a.ctx.config, '198.51.100.1'),
			userId: user.id
		};
		expect(recordRateLimited(a.ctx, input)).toBe(true);
		expect(recordRateLimited(a.ctx, input)).toBe(false);
		a.clock.advance(61_000);
		expect(recordRateLimited(a.ctx, input)).toBe(true);
	});
});

describe('audit rows hold no raw identifiers', () => {
	it('stores hashes of the email and the IP address, never the text', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		await attempt(email, 'wrong password!', '203.0.113.10');
		await attempt('ghost@example.test', 'wrong password!', '203.0.113.10');
		const dump = JSON.stringify(auditRows(a.ctx));
		expect(dump).not.toContain(email);
		expect(dump).not.toContain('ghost@example.test');
		expect(dump).not.toContain('203.0.113.10');
		expect(dump).not.toContain('wrong password');
		for (const row of failures()) {
			expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
			expect(row.entityId).toMatch(/^[0-9a-f]{64}$/);
		}
	});
});

describe('createLoginGate', () => {
	function deferred() {
		let resolve!: () => void;
		const promise = new Promise<void>((r) => {
			resolve = r;
		});
		return { promise, resolve };
	}

	it('runs tasks one at a time, in the order they arrive', async () => {
		const gate = createLoginGate(8);
		const order: string[] = [];
		const first = deferred();
		const p1 = gate.run(async () => {
			order.push('1 start');
			await first.promise;
			order.push('1 end');
		});
		const p2 = gate.run(async () => {
			order.push('2 start');
		});
		await Promise.resolve();
		expect(order).toEqual(['1 start']);
		first.resolve();
		await Promise.all([p1, p2]);
		expect(order).toEqual(['1 start', '1 end', '2 start']);
		expect(gate.size).toBe(0);
	});

	it('refuses beyond the queue cap without running the task', async () => {
		const gate = createLoginGate(2);
		const hold = deferred();
		const ran: number[] = [];
		const runs = [0, 1, 2, 3, 4].map((n) =>
			gate.run(async () => {
				ran.push(n);
				await hold.promise;
				return n;
			})
		);
		const refused = await Promise.all(runs.slice(3));
		expect(refused).toEqual([{ ok: false }, { ok: false }]);
		hold.resolve();
		const admitted = await Promise.all(runs.slice(0, 3));
		expect(admitted).toEqual([
			{ ok: true, value: 0 },
			{ ok: true, value: 1 },
			{ ok: true, value: 2 }
		]);
		expect(ran).toEqual([0, 1, 2]);
		expect(gate.size).toBe(0);
	});

	it('keeps working after a task throws', async () => {
		const gate = createLoginGate(2);
		await expect(
			gate.run(async () => {
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		expect(gate.size).toBe(0);
		expect(await gate.run(async () => 7)).toEqual({ ok: true, value: 7 });
	});
});

// The limits that ADR 0003 ("A sustained probe keeps the owner locked out") and DEPLOYMENT.md
// describe. These tests pin what the code really does, so the documents cannot drift back to
// claiming the lock "ends by itself" while someone is still guessing.
describe('a sustained probe (documented limit, ADR 0003)', () => {
	const OWNER_IP = '203.0.113.99';
	const owner = (email: string) => attempt(email, DEFAULT_PASSWORD, OWNER_IP);
	const seconds = (ms: number) => Math.round(ms / 1000);

	it('renews the lock at every expiry while the guessing goes on, and ends 15 minutes after the last guess', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		const start = a.clock().getTime();
		const ownerWins: number[] = [];

		// One wrong password per second from a new address every time (so the per-address lock plays
		// no part), and the owner, from a clean address, trying the correct password every 7 seconds
		// once the account is locked.
		for (let s = 0; s < 1900; s += 1) {
			await attempt(email, 'wrong password!', `198.51.100.${(s % 250) + 1}`);
			if (s >= 5 && s % 7 === 5 && (await owner(email)).ok) ownerWins.push(s);
			a.clock.advance(1000);
		}
		expect(ownerWins).toEqual([]);

		// Exactly one real guess per lock: the first one after each expiry. It fails, counts, and the
		// next, longer lock starts: 30 s, 60 s, 2, 4, 8, then the 15-minute cap.
		const guessAt = failures().map((row) => seconds(Date.parse(row.createdAt) - start));
		expect(guessAt).toEqual([0, 1, 2, 3, 4, 34, 94, 214, 454, 934, 1834]);

		const key = accountKey(a.ctx.config, email);
		const state = checkLockout(a.ctx, { accountKey: key, ipHash: hashIp(a.ctx.config, '1.1.1.1') });
		expect(state.locked).toBe(true);
		expect(state.until!.getTime() - (start + 1834_000)).toBe(LOCKOUT_CAP_MS);

		// The guessing stops. The lock then ends by itself, 15 minutes after the last guess, and
		// the owner is back in at the first try after that.
		let backIn: number | null = null;
		for (let s = 1900; backIn === null && s < 4000; s += 10) {
			a.clock.set(new Date(start + s * 1000).toISOString());
			if ((await owner(email)).ok) backIn = s;
		}
		expect(backIn).not.toBeNull();
		expect(backIn! - 1834).toBeGreaterThanOrEqual(15 * 60);
		expect(backIn! - 1834).toBeLessThan(15 * 60 + 10);
	}, 60_000);

	it('lets the owner past the password step at an expiry only to be locked again before the second factor', async () => {
		const seeded = await seedUser(a.ctx, { totp: true });
		const { email } = seeded;
		for (let i = 0; i < 5; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 1}`);
		a.clock.advance(30_000); // the first lock has just ended

		// The owner's request happens to land before the next guess ...
		const first = await owner(email);
		expect(first.ok).toBe(true);
		// ... which then fails and starts a new lock (60 s) ...
		expect(await attempt(email, 'wrong password!', '198.51.100.200')).toEqual({ ok: false });
		// ... so the second factor, a moment later, is refused although the code is right.
		a.clock.advance(5000);
		const second = await secondFactorStep(a.ctx, {
			presentedToken: first.ok ? first.session.token : undefined,
			code: currentCode(seeded.secret!, a.clock),
			client: client(OWNER_IP)
		});
		expect(second).toEqual({ ok: false, reason: 'invalid' });
		expect(auditRows(a.ctx, 'auth.login.success')).toEqual([]);
	});

	it('is not cleared by soft-deleting the user and creating it again with the same email; a different email starts at zero', async () => {
		const { email, user: row } = await seedUser(a.ctx, { totp: true });
		for (let i = 0; i < 5; i += 1) await attempt(email, 'wrong password!', `198.51.100.${i + 1}`);
		expect(await owner(email)).toEqual({ ok: false });

		// The documented break-glass: soft delete, then `user:create` again (createUser is what the
		// command calls). The counter belongs to the email text, and audit_log cannot be edited.
		const at = a.clock.iso();
		a.ctx.db.update(user).set({ deletedAt: at, updatedAt: at }).where(eq(user.id, row.id)).run();
		await seedUser(a.ctx, { email });
		expect(await owner(email)).toEqual({ ok: false });

		const other = await seedUser(a.ctx, { email: 'owner-new@example.test' });
		expect((await owner(other.email)).ok).toBe(true);
	});

	it('refuses the owner like anyone else while more than 9 login requests are in flight, and keeps no state', async () => {
		const { email } = await seedUser(a.ctx, { totp: true });
		verifyPassword.mockClear();

		// Nine admitted (one running, eight waiting). Different emails and addresses, so no lockout.
		const flood = Array.from({ length: 9 }, (_, i) =>
			attempt(`flood-${i}@example.test`, 'wrong password!', `198.51.100.${i + 1}`)
		);
		expect(await owner(email)).toEqual({ ok: false }); // the tenth in flight: refused unworked
		await Promise.all(flood);
		expect(verifyPassword).toHaveBeenCalledTimes(9);
		expect(failures()).toHaveLength(9);

		// The flood is over: the same login works at once.
		expect((await owner(email)).ok).toBe(true);
	});
});
