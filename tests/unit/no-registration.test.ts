import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Acceptance: no route or form action creates a user; the only way to make one is the owner CLI
// (npm run user:create). Static checks over src/, next to the route enumeration test (which
// proves every route needs a session).
const root = resolve(import.meta.dirname, '../..');
const srcDir = join(root, 'src');

function sourceFiles(dir: string): { path: string; text: string }[] {
	return readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.filter((name) => /\.(ts|js|svelte)$/.test(name))
		.map((name) => ({
			path: relative(root, join(dir, name)).split(sep).join('/'),
			text: readFileSync(join(dir, name), 'utf8')
		}));
}

const files = sourceFiles(srcDir);
const routeFiles = files.filter((file) => file.path.startsWith('src/routes/'));

describe('no registration route', () => {
	it('scans the real source tree', () => {
		expect(files.length).toBeGreaterThan(40);
		expect(routeFiles.map((file) => file.path)).toContain('src/routes/login/+page.server.ts');
	});

	it('has no route whose path suggests sign-up, invitation or password reset', () => {
		const suspicious = routeFiles
			.map((file) => file.path)
			.filter((path) =>
				/register|sign-?up|signup|sign_up|join|invite|invitation|create-account|new-user|reset|forgot|recover-password|password-reset/i.test(
					path.replace(/^src\/routes\//, '')
				)
			);
		expect(suspicious).toEqual([]);
	});

	it('does not create users, set passwords or hash passwords from any route or component', () => {
		const offenders = routeFiles
			.filter((file) => /\b(createUser|hashPassword|passwordHash|password_hash)\b/.test(file.text))
			.map((file) => file.path);
		expect(offenders).toEqual([]);
		const inserts = routeFiles
			.filter((file) => /\.insert\(\s*user\b|insert into "?user"?/i.test(file.text))
			.map((file) => file.path);
		expect(inserts).toEqual([]);
	});

	it('imports createUser only in the owner CLI', () => {
		const importers = files
			.filter((file) => /import\s*\{[^}]*\bcreateUser\b[^}]*\}\s*from/.test(file.text))
			.map((file) => file.path);
		expect(importers).toEqual(['src/lib/server/auth/cli.ts']);
	});

	it('imports hashPassword only where users are created, and the password module itself', () => {
		const importers = files
			.filter((file) => /import\s*\{[^}]*\bhashPassword\b[^}]*\}\s*from/.test(file.text))
			.map((file) => file.path);
		expect(importers).toEqual(['src/lib/server/auth/users.ts']);
	});

	it('offers no form action named like registration', () => {
		const names = routeFiles
			.filter((file) => file.path.endsWith('+page.server.ts'))
			.flatMap((file) => [...file.text.matchAll(/^\t\[ACTION\.(\w+)\]: async/gm)].map((m) => m[1]));
		expect(names.length).toBeGreaterThan(3);
		expect(names.filter((name) => /regist|signup|create|invite|reset/i.test(name))).toEqual([]);
	});
});

describe('no hard delete in the auth code (CLAUDE.md rule 1)', () => {
	const authFiles = files.filter((file) => file.path.startsWith('src/lib/server/auth/'));

	it('contains no DELETE FROM and no drizzle .delete( call', () => {
		expect(authFiles.length).toBeGreaterThan(10);
		const offenders = authFiles
			.filter((file) => /\bdelete\s+from\b/i.test(file.text) || /\.delete\s*\(/.test(file.text))
			.map((file) => file.path);
		expect(offenders).toEqual([]);
	});

	it('exports nothing that deletes, removes or purges', () => {
		const exported = authFiles.flatMap((file) =>
			[...file.text.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1])
		);
		expect(exported.filter((name) => /delete|remove|purge|destroy|truncate/i.test(name))).toEqual(
			[]
		);
	});
});
