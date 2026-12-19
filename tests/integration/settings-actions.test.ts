import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { actions, load } from '../../src/routes/(app)/settings/+page.server';
import { hashIp } from '../../src/lib/server/auth/audit';
import { setAuthContext } from '../../src/lib/server/auth/context';
import { issueSession, resolveSession } from '../../src/lib/server/auth/session';
import { session } from '../../src/lib/server/db/schema';
import { totpCode } from '../../src/lib/server/auth/totp';
import { formatLocalDateTime } from '../../src/lib/time';
import {
	ANDROID_CHROME,
	auditRows,
	createTestAuth,
	DAY,
	levelOf,
	seedUser,
	type TestAuth
} from '../helpers/auth';
import { fakeEvent, type FakeEventOptions } from '../helpers/event';

let a: TestAuth;
beforeEach(() => {
	a = createTestAuth({ start: '2026-12-12T10:00:00.000Z' });
	setAuthContext(a.ctx);
});
afterEach(() => {
	setAuthContext(undefined);
	a.close();
});

/** A full (active) session for `userId`, and the locals the guard would have set for it. */
function login(userId: string, state: 'active' | 'pending' = 'active') {
	const issued = issueSession(a.ctx.db, a.clock(), {
		userId,
		state,
		deviceLabel: 'Chrome op Android'
	});
	return { issued, locals: resolveSession(a.ctx, issued.token) };
}

function localsOf(sessionLogin: {
	locals: ReturnType<typeof resolveSession>;
}): FakeEventOptions['locals'] {
	const { level, user, session: info } = sessionLogin.locals;
	return { level, user, session: info };
}

function actionEvent(sessionLogin: ReturnType<typeof login>, form: Record<string, string> = {}) {
	return fakeEvent({
		method: 'POST',
		path: '/settings',
		form,
		headers: { 'user-agent': ANDROID_CHROME },
		sessionCookie: sessionLogin.issued.token,
		locals: localsOf(sessionLogin)
	});
}

const run = (name: keyof typeof actions, event: ReturnType<typeof fakeEvent>['event']) =>
	(actions[name] as (e: typeof event) => Promise<unknown>)(event);

describe('settings load: the session list', () => {
	it("lists only the caller's own live active sessions, newest first, with the current one marked", async () => {
		const owner = await seedUser(a.ctx, { email: 'owner@example.test', totp: true });
		const other = await seedUser(a.ctx, { email: 'other@example.test', totp: true });

		const first = login(owner.user.id);
		a.clock.advance(60_000);
		const second = login(owner.user.id);
		login(owner.user.id, 'pending'); // a half-finished login is not a device
		const revoked = login(owner.user.id);
		a.t.sqlite
			.prepare('UPDATE session SET deleted_at = ? WHERE id = ?')
			.run(a.clock.iso(), revoked.issued.sessionId);
		login(other.user.id); // someone else's

		const data = (await load(fakeEvent({ locals: localsOf(second) }).event as never)) as Awaited<
			ReturnType<typeof load>
		> & {
			sessions: { id: string; current: boolean }[];
		};
		expect(data.sessions.map((item) => item.id)).toEqual([
			second.issued.sessionId,
			first.issued.sessionId
		]);
		expect(data.sessions.map((item) => item.current)).toEqual([true, false]);
	});

	it('drops sessions that expired by idleness or age, but keeps their rows', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const old = login(owner.user.id);
		a.clock.advance(31 * DAY);
		const fresh = login(owner.user.id);

		const data = (await load(fakeEvent({ locals: localsOf(fresh) }).event as never)) as {
			sessions: { id: string }[];
		};
		expect(data.sessions.map((item) => item.id)).toEqual([fresh.issued.sessionId]);
		expect(
			a.ctx.db.select().from(session).where(eq(session.id, old.issued.sessionId)).all()
		).toHaveLength(1);
	});

	it('formats the times on the server in Europe/Amsterdam (winter: UTC+1)', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const current = login(owner.user.id);
		const data = (await load(fakeEvent({ locals: localsOf(current) }).event as never)) as {
			sessions: {
				createdAt: string;
				createdText: string;
				lastSeenText: string;
				deviceLabel: string;
			}[];
		};
		const [item] = data.sessions;
		expect(item.createdAt).toBe('2026-12-12T10:00:00.000Z');
		expect(item.createdText).toBe('12-12-2026 11:00');
		expect(item.createdText).toBe(formatLocalDateTime(item.createdAt));
		expect(item.lastSeenText).toBe('12-12-2026 11:00');
		expect(item.deviceLabel).toBe('Chrome op Android');
	});

	it('formats summer time as UTC+2', async () => {
		a.clock.set('2026-07-01T10:00:00.000Z');
		const owner = await seedUser(a.ctx, { totp: true });
		const current = login(owner.user.id);
		const data = (await load(fakeEvent({ locals: localsOf(current) }).event as never)) as {
			sessions: { createdText: string }[];
		};
		expect(data.sessions[0].createdText).toBe('01-07-2026 12:00');
	});

	it('counts the usable recovery codes', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const data = (await load(
			fakeEvent({ locals: localsOf(login(owner.user.id)) }).event as never
		)) as {
			usableRecoveryCodes: number;
		};
		expect(data.usableRecoveryCodes).toBe(10);
	});

	it('redirects to /login without a full session', async () => {
		await expect((async () => load(fakeEvent().event as never))()).rejects.toMatchObject({
			status: 303,
			location: '/login'
		});
	});
});

describe('revoke', () => {
	it('revokes another own session: soft-deleted, audited once, its cookie is dead next request', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const phone = login(owner.user.id);
		const laptop = login(owner.user.id);

		const result = await run(
			'revoke',
			actionEvent(laptop, { sessionId: phone.issued.sessionId }).event
		);
		expect(result).toMatchObject({ kind: 'revoke', message: expect.stringContaining('uitgelogd') });

		const row = a.ctx.db.select().from(session).where(eq(session.id, phone.issued.sessionId)).get();
		expect(row?.deletedAt).toBe(a.clock.iso()); // kept, not deleted
		expect(levelOf(a.ctx, phone.issued.token)).toBe('anonymous');
		expect(levelOf(a.ctx, laptop.issued.token)).toBe('full');

		const rows = auditRows(a.ctx, 'auth.session.revoked');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			userId: owner.user.id,
			entityId: phone.issued.sessionId,
			ipHash: hashIp(a.ctx.config, '203.0.113.10')
		});
	});

	it("cannot revoke another user's session: nothing changes, nothing is audited", async () => {
		const owner = await seedUser(a.ctx, { email: 'owner@example.test', totp: true });
		const stranger = await seedUser(a.ctx, { email: 'stranger@example.test', totp: true });
		const mine = login(owner.user.id);
		const theirs = login(stranger.user.id);

		const result = await run(
			'revoke',
			actionEvent(mine, { sessionId: theirs.issued.sessionId }).event
		);
		expect(result).toMatchObject({ kind: 'revoke', message: expect.stringContaining('niets') });
		expect(levelOf(a.ctx, theirs.issued.token)).toBe('full');
		expect(auditRows(a.ctx, 'auth.session.revoked')).toEqual([]);
	});

	it('refuses a malformed or missing session id', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const mine = login(owner.user.id);
		for (const form of [
			{} as Record<string, string>,
			{ sessionId: '' },
			{ sessionId: "1' OR '1'='1" },
			{ sessionId: 'not-a-uuid' }
		]) {
			expect(await run('revoke', actionEvent(mine, form).event)).toMatchObject({ status: 400 });
		}
		expect(auditRows(a.ctx, 'auth.session.revoked')).toEqual([]);
	});

	it('revoking the device in use logs it out: cookie cleared, redirect to /login', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const mine = login(owner.user.id);
		const { event, cookies } = actionEvent(mine, { sessionId: mine.issued.sessionId });
		await expect(run('revoke', event)).rejects.toMatchObject({ status: 303, location: '/login' });
		expect(cookies.set).toHaveBeenCalledWith(
			'__Host-session',
			'',
			expect.objectContaining({ maxAge: 0, secure: true, httpOnly: true, path: '/' })
		);
		expect(levelOf(a.ctx, mine.issued.token)).toBe('anonymous');
	});

	it('refuses anyone who is not fully logged in', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const target = login(owner.user.id);
		const pending = login(owner.user.id, 'pending');
		const result = await run(
			'revoke',
			actionEvent(pending, { sessionId: target.issued.sessionId }).event
		);
		expect(result).toMatchObject({ status: 403 });
		expect(levelOf(a.ctx, target.issued.token)).toBe('full');
	});
});

describe('revokeOthers', () => {
	it('revokes every other session of the caller, keeps the current one, and audits once', async () => {
		const owner = await seedUser(a.ctx, { email: 'owner@example.test', totp: true });
		const stranger = await seedUser(a.ctx, { email: 'stranger@example.test', totp: true });
		const one = login(owner.user.id);
		const two = login(owner.user.id);
		const current = login(owner.user.id);
		const theirs = login(stranger.user.id);

		const result = await run('revokeOthers', actionEvent(current).event);
		expect(result).toMatchObject({
			kind: 'revokeOthers',
			message: expect.stringContaining('andere')
		});
		expect(levelOf(a.ctx, one.issued.token)).toBe('anonymous');
		expect(levelOf(a.ctx, two.issued.token)).toBe('anonymous');
		expect(levelOf(a.ctx, current.issued.token)).toBe('full');
		expect(levelOf(a.ctx, theirs.issued.token)).toBe('full');

		const rows = auditRows(a.ctx, 'auth.session.revoked');
		expect(rows).toHaveLength(1);
		expect(JSON.parse(rows[0].detailJson ?? '{}')).toEqual({ scope: 'others', count: 2 });
	});

	it('says there was nothing to do when there are no other sessions, and writes no row', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const only = login(owner.user.id);
		expect(await run('revokeOthers', actionEvent(only).event)).toMatchObject({
			message: expect.stringContaining('niets')
		});
		expect(auditRows(a.ctx, 'auth.session.revoked')).toEqual([]);
	});
});

describe('regenerate recovery codes', () => {
	it('needs a valid current TOTP code', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const mine = login(owner.user.id);
		a.clock.advance(30_000);
		const result = await run('regenerate', actionEvent(mine, { code: '000000' }).event);
		expect(result).toMatchObject({ status: 401 });
		expect(auditRows(a.ctx, 'auth.recovery_codes.regenerated')).toEqual([]);
	});

	it('gives ten new codes once when the code is right, and audits it', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const mine = login(owner.user.id);
		const result = (await run(
			'regenerate',
			actionEvent(mine, { code: totpCode(owner.secret!, a.clock().getTime()) }).event
		)) as { kind: string; recoveryCodes: string[] };
		expect(result.kind).toBe('regenerate');
		expect(result.recoveryCodes).toHaveLength(10);
		expect(auditRows(a.ctx, 'auth.recovery_codes.regenerated')).toHaveLength(1);
	});

	it('refuses a session that is not fully logged in, even with a right code', async () => {
		const owner = await seedUser(a.ctx, { totp: true });
		const pending = login(owner.user.id, 'pending');
		const result = await run(
			'regenerate',
			actionEvent(pending, { code: totpCode(owner.secret!, a.clock().getTime()) }).event
		);
		expect(result).toMatchObject({ status: 403 });
		expect(auditRows(a.ctx, 'auth.recovery_codes.regenerated')).toEqual([]);
	});
});
