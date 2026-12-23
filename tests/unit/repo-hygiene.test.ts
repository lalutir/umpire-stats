import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const readText = (file: string) => readFileSync(resolve(root, file), 'utf8');
const lines = (file: string) =>
	readText(file)
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'));

describe('line endings', () => {
	it('.gitattributes forces LF, so prettier --check passes on a Windows checkout', () => {
		expect(lines('.gitattributes')).toContain('* text=auto eol=lf');
	});

	it('keeps binary files out of text normalisation (icons now, form PDFs later)', () => {
		const rules = lines('.gitattributes');
		expect(rules).toContain('*.png binary');
		expect(rules).toContain('*.ico binary');
		expect(rules).toContain('*.pdf binary');
		expect(rules).toContain('*.xlsx binary');
	});

	it('Prettier writes LF too', () => {
		expect((JSON.parse(readText('.prettierrc')) as { endOfLine?: string }).endOfLine).toBe('lf');
	});
});

// The tests use workbooks and PDFs built in code and never touch the owner's private folder
// (CLAUDE.md: never read import/private/). Only this file may name the path, to pin the ignore rule.
describe('tests stay away from private data', () => {
	it('no other test or helper mentions import/private', () => {
		const offenders = readdirSync(resolve(root, 'tests'), { recursive: true, encoding: 'utf8' })
			.filter((name) => /\.(ts|mjs|js)$/.test(name))
			.map((name) => name.split(sep).join('/'))
			.filter((name) => name !== 'unit/repo-hygiene.test.ts')
			.filter((name) => readText(`tests/${name}`).includes('import/private'));
		expect(offenders).toEqual([]);
	});
});

describe('.gitignore protects private data', () => {
	const rules = lines('.gitignore');

	it.each([
		'.env',
		'.env.*',
		'!.env.example',
		'deploy/certs/*',
		'data/*',
		'!data/.gitkeep',
		'*.db',
		'*.db-shm',
		'*.db-wal',
		'*.sqlite',
		'import/private/*',
		'*.xlsx',
		'*.pdf',
		'node_modules/',
		'.svelte-kit/',
		'build/'
	])('lists %s', (rule) => {
		expect(rules).toContain(rule);
	});
});

/**
 * Everything git would commit right now: tracked files plus untracked files that are not
 * ignored. Null when git is not available (for example a source tarball).
 */
function committableFiles(): string[] | null {
	try {
		const output = execFileSync(
			'git',
			['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
			{ cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
		);
		return output.split('\0').filter(Boolean);
	} catch {
		return null;
	}
}

describe('files that would be committed', () => {
	const files = committableFiles();
	const basename = (path: string) => path.split('/').pop() ?? path;

	it.skipIf(!files)('include no env files other than the .env.example templates', () => {
		const envFiles = files!.filter((path) => /^\.env(\..+)?$/.test(basename(path)));
		expect(envFiles.filter((path) => basename(path) !== '.env.example')).toEqual([]);
	});

	it.skipIf(!files)('include no databases or spreadsheets', () => {
		expect(
			files!.filter((path) => /\.(db|db-shm|db-wal|sqlite|xlsx|xls|xlsm)$/i.test(path))
		).toEqual([]);
	});

	it.skipIf(!files)('include PDFs only as test fixtures', () => {
		const pdfs = files!.filter((path) => /\.pdf$/i.test(path));
		expect(pdfs.filter((path) => !path.startsWith('tests/fixtures/'))).toEqual([]);
	});

	it.skipIf(!files)(
		'include nothing from data/, import/private/ or deploy/certs/ but .gitkeep',
		() => {
			const private_ = files!.filter((path) =>
				/^(data|import\/private|deploy\/certs|backups)\//.test(path)
			);
			expect(private_.filter((path) => basename(path) !== '.gitkeep')).toEqual([]);
		}
	);

	it.skipIf(!files)('include no dependency or build output', () => {
		const generated = files!.filter((path) =>
			/^(node_modules|\.svelte-kit|build|coverage|playwright-report|test-results)\//.test(path)
		);
		expect(generated).toEqual([]);
	});
});
