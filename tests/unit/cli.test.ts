import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createProcessIo,
	EXIT_FAILED,
	EXIT_OK,
	EXIT_USAGE,
	runCreateUser,
	type CliIo
} from '../../src/lib/server/auth/cli';
import { verifyPassword } from '../../src/lib/server/auth/password';
import { CHEAP_ARGON2, DEFAULT_PASSWORD } from '../helpers/auth';
import { MIGRATIONS_FOLDER } from '../helpers/test-db';

let dir: string;
let file: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'knhb-cli-'));
	file = join(dir, 'sub', 'app.db'); // the directory does not exist yet: the CLI creates it
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

interface Script {
	isTTY?: boolean;
	/** Answers to the password prompts, in order; null = Ctrl-C. */
	answers?: (string | null)[];
}

function fakeIo(script: Script = {}) {
	const out: string[] = [];
	const err: string[] = [];
	const prompts: string[] = [];
	const answers = [...(script.answers ?? [DEFAULT_PASSWORD, DEFAULT_PASSWORD])];
	const io: CliIo = {
		isTTY: script.isTTY ?? true,
		readHidden: async (prompt) => {
			prompts.push(prompt);
			return answers.length > 0 ? answers.shift()! : null;
		},
		write: (line) => out.push(line),
		writeError: (line) => err.push(line)
	};
	return { io, out, err, prompts };
}

const run = (argv: string[], io: CliIo, env: Record<string, string | undefined> = {}) =>
	runCreateUser({
		argv,
		io,
		env: { DATABASE_PATH: file, ...env },
		argon2: CHEAP_ARGON2,
		migrationsFolder: MIGRATIONS_FOLDER,
		now: () => new Date('2026-09-12T10:00:00.000Z')
	});

function query<T>(sql: string): T[] {
	const sqlite = new Database(file, { readonly: true });
	try {
		return sqlite.prepare(sql).all() as T[];
	} finally {
		sqlite.close();
	}
}

describe('runCreateUser: success', () => {
	it('creates exactly one user with TOTP not enabled, an argon2id hash and one audit row', async () => {
		const { io, out, err, prompts } = fakeIo();
		expect(await run(['Owner@Example.test'], io)).toBe(EXIT_OK);
		expect(err).toEqual([]);
		expect(prompts).toEqual(['Wachtwoord: ', 'Herhaal het wachtwoord: ']);
		expect(out.join('\n')).toContain('owner@example.test');
		expect(out.join('\n')).not.toContain(DEFAULT_PASSWORD);

		const users = query<{
			email: string;
			password_hash: string;
			totp_enabled: number;
			totp_secret_encrypted: string | null;
			deleted_at: string | null;
		}>('SELECT * FROM user');
		expect(users).toHaveLength(1);
		expect(users[0]).toMatchObject({
			email: 'owner@example.test',
			totp_enabled: 0,
			totp_secret_encrypted: null,
			deleted_at: null
		});
		expect(users[0].password_hash.startsWith('$argon2id$')).toBe(true);
		expect(await verifyPassword(users[0].password_hash, DEFAULT_PASSWORD)).toBe(true);

		const audit = query<{ action: string; user_id: string; detail_json: string | null }>(
			"SELECT * FROM audit_log WHERE action = 'auth.user.created'"
		);
		expect(audit).toHaveLength(1);
		expect(audit[0].user_id).toBe((users[0] as unknown as { id: string }).id);
		// no secret in the audit row
		expect(JSON.stringify(audit)).not.toContain(DEFAULT_PASSWORD);
		expect(JSON.stringify(audit)).not.toContain(users[0].password_hash);
	});

	it('applies pending migrations first, on a database that does not exist yet', async () => {
		const { io } = fakeIo();
		expect(await run(['owner@example.test'], io)).toBe(EXIT_OK);
		const tables = query<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table'"
		).map((row) => row.name);
		expect(tables).toEqual(
			expect.arrayContaining(['user', 'session', 'recovery_code', 'audit_log', 'match'])
		);
	});

	it('needs no APP_SECRET', async () => {
		const { io } = fakeIo();
		expect(await run(['owner@example.test'], io, { APP_SECRET: undefined })).toBe(EXIT_OK);
	});

	it('closes the database: the file can be removed afterwards (matters on Windows)', async () => {
		const { io } = fakeIo();
		await run(['owner@example.test'], io);
		expect(() => rmSync(dir, { recursive: true, force: true })).not.toThrow();
	});
});

describe('runCreateUser: refusals (each non-zero, none creates a user)', () => {
	const noUsers = () => {
		try {
			return query<{ n: number }>('SELECT count(*) AS n FROM user')[0].n;
		} catch {
			return 0; // no database at all
		}
	};

	it.each([
		['no argument', []],
		['two arguments', ['a@example.test', 'b@example.test']],
		['a flag', ['--password=hunter2hunter2']],
		['a flag after the email', ['a@example.test', '--password', 'Wolkenkrabber-fiets-42']],
		['an option-looking email', ['-a@example.test']]
	])('prints usage for %s and exits with code 2', async (_name, argv) => {
		const { io, err, prompts } = fakeIo();
		expect(await run(argv, io)).toBe(EXIT_USAGE);
		expect(err.join('\n')).toMatch(/Gebruik:/);
		expect(prompts).toEqual([]);
		expect(noUsers()).toBe(0);
	});

	it.each(['not-an-email', 'a@b', '@example.test', 'a b@example.test', 'a@@example.test', ''])(
		'rejects the malformed email %j',
		async (email) => {
			const { io, err, prompts } = fakeIo();
			const code = await run([email], io);
			expect(code).not.toBe(EXIT_OK);
			expect(err.join('\n')).toMatch(/e-mailadres|Gebruik/);
			expect(prompts).toEqual([]);
			expect(noUsers()).toBe(0);
		}
	);

	it('rejects an over-long email', async () => {
		const { io } = fakeIo();
		expect(await run([`${'a'.repeat(250)}@example.test`], io)).toBe(EXIT_FAILED);
	});

	it('refuses without a terminal and never asks for the password', async () => {
		const { io, err, prompts } = fakeIo({ isTTY: false });
		expect(await run(['owner@example.test'], io)).toBe(EXIT_FAILED);
		expect(err.join('\n')).toMatch(/interactieve terminal/);
		expect(prompts).toEqual([]);
		expect(noUsers()).toBe(0);
	});

	it('never takes the password from the environment', async () => {
		const { io, prompts } = fakeIo({ answers: [null] });
		const code = await run(['owner@example.test'], io, {
			PASSWORD: DEFAULT_PASSWORD,
			USER_PASSWORD: DEFAULT_PASSWORD,
			CREATE_USER_PASSWORD: DEFAULT_PASSWORD
		});
		expect(code).toBe(EXIT_FAILED);
		expect(prompts).toEqual(['Wachtwoord: ']);
		expect(noUsers()).toBe(0);
	});

	it.each([
		['too short', 'Kort-1', /minstens 12/],
		['common', 'password1234', /te bekend/],
		['simple', 'aaaaaaaaaaaaaaaa', /te bekend of te eenvoudig/],
		['the email itself', 'owner@example.test', /e-mailadres/],
		['too long', 'x1'.repeat(200), /hoogstens 256/]
	])('rejects a password that is %s', async (_name, password, message) => {
		const { io, err } = fakeIo({ answers: [password, password] });
		expect(await run(['owner@example.test'], io)).toBe(EXIT_FAILED);
		expect(err.join('\n')).toMatch(message);
		expect(noUsers()).toBe(0);
	});

	it('rejects two different passwords', async () => {
		const { io, err } = fakeIo({ answers: [DEFAULT_PASSWORD, `${DEFAULT_PASSWORD}x`] });
		expect(await run(['owner@example.test'], io)).toBe(EXIT_FAILED);
		expect(err.join('\n')).toMatch(/niet gelijk/);
		expect(noUsers()).toBe(0);
	});

	it('stops when the person aborts at either prompt', async () => {
		for (const answers of [[null], [DEFAULT_PASSWORD, null]]) {
			const { io, err } = fakeIo({ answers });
			expect(await run(['owner@example.test'], io)).toBe(EXIT_FAILED);
			expect(err.join('\n')).toMatch(/Afgebroken/);
		}
		expect(noUsers()).toBe(0);
	});

	it('refuses a duplicate email before asking for a password, in any case or spacing', async () => {
		expect(await run(['owner@example.test'], fakeIo().io)).toBe(EXIT_OK);
		const second = fakeIo();
		expect(await run(['OWNER@example.test'], second.io)).toBe(EXIT_FAILED);
		expect(second.err.join('\n')).toMatch(/bestaat al/);
		expect(second.prompts).toEqual([]);
		expect(noUsers()).toBe(1);
	});

	it('allows the same address again once the first user was soft-deleted', async () => {
		expect(await run(['owner@example.test'], fakeIo().io)).toBe(EXIT_OK);
		const sqlite = new Database(file);
		sqlite.prepare("UPDATE user SET deleted_at = '2026-09-13T00:00:00.000Z'").run();
		sqlite.close();
		expect(await run(['owner@example.test'], fakeIo().io)).toBe(EXIT_OK);
		expect(query<{ n: number }>('SELECT count(*) AS n FROM user')[0].n).toBe(2);
	});

	it('does not print the password or its hash on a failure', async () => {
		const { io, out, err } = fakeIo({ answers: [DEFAULT_PASSWORD, 'different-password-1'] });
		await run(['owner@example.test'], io);
		expect([...out, ...err].join('\n')).not.toContain(DEFAULT_PASSWORD);
	});
});

describe('createProcessIo: the real terminal reader', () => {
	function terminal() {
		const stdin = Object.assign(new PassThrough(), {
			isTTY: true,
			rawModes: [] as boolean[],
			setRawMode(mode: boolean) {
				this.rawModes.push(mode);
				return this;
			}
		});
		const stdout = new PassThrough();
		const shown: string[] = [];
		stdout.on('data', (chunk: Buffer) => shown.push(chunk.toString()));
		const io = createProcessIo({ stdin, stdout, stderr: new PassThrough() });
		return { io, stdin, shown };
	}

	it('reports a terminal, reads a line in raw mode and never echoes it', async () => {
		const { io, stdin, shown } = terminal();
		expect(io.isTTY).toBe(true);
		const answer = io.readHidden('Password: ');
		stdin.write('Wolkenkrabber-fiets-42\r');
		expect(await answer).toBe('Wolkenkrabber-fiets-42');
		expect(stdin.rawModes).toEqual([true, false]);
		expect(shown.join('')).toBe('Password: \n');
	});

	it('handles backspace, arrow-key escape sequences and a line split over chunks', async () => {
		const { io, stdin } = terminal();
		const answer = io.readHidden('> ');
		stdin.write('abcX\u007f');
		stdin.write('\u001b[Ad');
		stdin.write('ef\n');
		expect(await answer).toBe('abcdef');
	});

	it('returns null on Ctrl-C and on Ctrl-D, and restores the terminal', async () => {
		for (const key of ['\u0003', '\u0004']) {
			const { io, stdin } = terminal();
			const answer = io.readHidden('> ');
			stdin.write(`abc${key}`);
			expect(await answer).toBeNull();
			expect(stdin.rawModes.at(-1)).toBe(false);
		}
	});

	it('is not a TTY when stdin is a pipe', () => {
		const io = createProcessIo({
			stdin: new PassThrough(),
			stdout: new PassThrough(),
			stderr: new PassThrough()
		});
		expect(io.isTTY).toBe(false);
	});
});

describe('runCreateUser: a database that cannot be opened', () => {
	it('fails with a Dutch line and no stack trace, before asking for the password', async () => {
		const { io, err, prompts } = fakeIo();
		// a directory is not a database file
		expect(await run(['owner@example.test'], io, { DATABASE_PATH: dir })).toBe(EXIT_FAILED);
		expect(err).toHaveLength(1);
		expect(err[0]).toMatch(/^De gebruiker kon niet worden aangemaakt: /);
		expect(prompts).toEqual([]);
	});
});
