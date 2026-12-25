// The owner-creation command: `npm run user:create -- <email>`, or in the production image
// `node build/scripts/create-user.js <email>`. It is the only way a user comes into existence;
// there is no registration route.
//
// The password is read from an interactive terminal with echo off, twice. It is never accepted from
// an argument or an environment variable (those end up in shell history and process listings).
// The command needs no APP_SECRET: it only hashes the password and writes the user row.
//
// Everything is injected (arguments, terminal, environment, clock) so the tests run it without a
// terminal. Relative imports only: the same file is bundled for the image by scripts/build-cli.mjs
// and run with tsx in development.

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fill } from '../../i18n/format';
import { nl } from '../../i18n/nl';
import { PRODUCTION_ARGON2, type Argon2Params } from './config';
import { DEFAULT_MIGRATIONS_FOLDER, migrateDatabase, openDatabase } from '../db/client';
import { databasePath } from '../db/path';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, checkPasswordPolicy } from './password';
import { cliEmailSchema } from './schemas';
import { CreateUserFailure, createUser, findLiveUserByEmail, type CreateUserError } from './users';

/** What the command needs from a terminal. */
export interface CliIo {
	/** True when stdin is an interactive terminal. The password is never read from anything else. */
	isTTY: boolean;
	/** Prints `prompt`, reads a line with echo off. Null when the person aborted (Ctrl-C, Ctrl-D). */
	readHidden(prompt: string): Promise<string | null>;
	write(line: string): void;
	writeError(line: string): void;
}

export interface CliOptions {
	/** The arguments after the script name. */
	argv: string[];
	io: CliIo;
	env: Record<string, string | undefined>;
	now?: () => Date;
	/** Tests pass a cheap cost; the default is the production cost. */
	argon2?: Argon2Params;
	migrationsFolder?: string;
}

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;

const text = nl.cli.createUser;

const PROBLEMS: Record<CreateUserError, string> = {
	too_short: fill(text.tooShort, { min: PASSWORD_MIN_LENGTH }),
	too_long: fill(text.tooLong, { max: PASSWORD_MAX_LENGTH }),
	common: text.common,
	same_as_email: text.sameAsEmail,
	duplicate_email: text.duplicate,
	invalid_email: text.invalidEmail
};

export async function runCreateUser(options: CliOptions): Promise<number> {
	const { argv, io, env } = options;

	// Exactly one argument: the email. Anything else (including --password=...) is refused, so a
	// password can never travel on the command line.
	if (argv.length !== 1 || argv[0].startsWith('-')) {
		io.writeError(text.usage);
		return EXIT_USAGE;
	}
	const parsed = cliEmailSchema.safeParse(argv[0]);
	if (!parsed.success) {
		io.writeError(PROBLEMS.invalid_email);
		return EXIT_FAILED;
	}
	const email = parsed.data;

	if (!io.isTTY) {
		io.writeError(text.noTerminal);
		return EXIT_FAILED;
	}

	const fail = (error: unknown) => {
		// Never print the error object: it can carry SQL parameters. The message suffices.
		const reason = error instanceof Error ? error.message : nl.cli.unknownError;
		io.writeError(fill(text.failed, { reason }));
		return EXIT_FAILED;
	};
	let db: ReturnType<typeof openDatabase>;
	try {
		const file = databasePath(env);
		if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
		db = openDatabase(file);
	} catch (error) {
		return fail(error);
	}
	try {
		// First apply what is pending, so a fresh database works and an old one is brought up to date.
		migrateDatabase(db, options.migrationsFolder ?? DEFAULT_MIGRATIONS_FOLDER);

		// Refuse a duplicate before asking for a password.
		if (findLiveUserByEmail(db, email)) {
			io.writeError(PROBLEMS.duplicate_email);
			return EXIT_FAILED;
		}

		const password = await io.readHidden(text.password);
		if (password === null) {
			io.writeError(text.aborted);
			return EXIT_FAILED;
		}
		const problem = checkPasswordPolicy(password, email);
		if (problem) {
			io.writeError(PROBLEMS[problem]);
			return EXIT_FAILED;
		}
		const again = await io.readHidden(text.repeat);
		if (again === null) {
			io.writeError(text.aborted);
			return EXIT_FAILED;
		}
		if (again !== password) {
			io.writeError(text.mismatch);
			return EXIT_FAILED;
		}

		await createUser(
			{
				db,
				now: options.now ?? (() => new Date()),
				config: { argon2: options.argon2 ?? PRODUCTION_ARGON2 }
			},
			{ email, password }
		);
		io.write(fill(text.created, { email }));
		return EXIT_OK;
	} catch (error) {
		if (!(error instanceof CreateUserFailure)) return fail(error);
		io.writeError(PROBLEMS[error.code]);
		return EXIT_FAILED;
	} finally {
		db.$client.close();
	}
}

/** The subset of process.stdin / stdout / stderr the real terminal reader needs. */
export interface ProcessLike {
	stdin: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => unknown };
	stdout: { write(text: string): unknown };
	stderr: { write(text: string): unknown };
}

/** The real terminal: a raw-mode line reader that never echoes what is typed. */
export function createProcessIo(proc: ProcessLike): CliIo {
	const { stdin, stdout, stderr } = proc;
	return {
		isTTY: Boolean(stdin.isTTY),
		write: (line) => void stdout.write(`${line}\n`),
		writeError: (line) => void stderr.write(`${line}\n`),
		readHidden: (prompt) =>
			new Promise((resolve) => {
				stdout.write(prompt);
				stdin.setRawMode?.(true);
				stdin.setEncoding('utf8');
				stdin.resume();
				let buffer = '';
				// 0 = normal, 1 = just after ESC, 2 = inside an escape sequence (arrow keys and so on)
				let escape = 0;

				const finish = (value: string | null) => {
					stdin.removeListener('data', onData);
					stdin.setRawMode?.(false);
					stdin.pause();
					stdout.write('\n');
					resolve(value);
				};
				const onData = (chunk: string | Buffer) => {
					for (const char of chunk.toString()) {
						if (escape === 1) {
							escape = char === '[' ? 2 : 0;
							continue;
						}
						if (escape === 2) {
							if (char >= '@' && char <= '~') escape = 0;
							continue;
						}
						if (char === '\u001b') escape = 1;
						else if (char === '\r' || char === '\n') return finish(buffer);
						else if (char === '\u0003' || char === '\u0004') return finish(null);
						else if (char === '\u007f' || char === '\b') buffer = [...buffer].slice(0, -1).join('');
						else if (char >= ' ') buffer += char;
					}
				};
				stdin.on('data', onData);
			})
	};
}
