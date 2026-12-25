// The full export (docs/decisions/0012-full-export.md) on a real database file with fictional
// data: every table, the manifest, the omitted secrets, the originals, the temporary copy and the
// download route.

import { existsSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { load as pageLoad } from '../../src/routes/(app)/export/+page.server';
import ExportPage from '../../src/routes/(app)/export/+page.svelte';
import { POST } from '../../src/routes/(app)/export/download/+server';
import { AUDIT_ACTIONS, hashIp, writeAudit } from '../../src/lib/server/auth/audit';
import {
	createAuthContext,
	setAuthContext,
	type AuthContext
} from '../../src/lib/server/auth/context';
import { issueSession, resolveSession } from '../../src/lib/server/auth/session';
import {
	createExport,
	OMITTED_COLUMNS,
	sweepExportLeftovers,
	type ExportManifest
} from '../../src/lib/server/export/export';
import { sha256Hex, storedPathFor, storeOriginal } from '../../src/lib/server/import/storage';
import {
	createFeedbackEntry,
	softDeleteFeedbackEntry
} from '../../src/lib/server/db/feedback-entries';
import { nl } from '../../src/lib/i18n/nl';
import { uuidv7 } from '../../src/lib/uuid';
import { openZip } from '../../src/lib/server/import/xlsx/zip';
import { ZIP_MAX_ENTRIES } from '../../src/lib/server/export/zip';
import { auditRows, fakeClock, seedUser, testConfig, type SeededUser } from '../helpers/auth';
import { parseCsv } from '../helpers/csv';
import { fakeEvent, type FakeEventOptions } from '../helpers/event';
import { createFileTestDb, createTestDb, rawInsert } from '../helpers/test-db';
import { loadSeed } from '../fixtures/seed';

const NOW = new Date('2026-12-24T10:00:00.000Z');

let t: ReturnType<typeof createFileTestDb>;
let ctx: AuthContext;
let owner: SeededUser;
let token: string;
let attachments: string;

beforeEach(async () => {
	t = createFileTestDb();
	const clock = fakeClock(NOW.toISOString());
	ctx = createAuthContext({ db: t.db, config: testConfig(), now: clock });
	setAuthContext(ctx);
	attachments = join(dirname(t.file), 'attachments');
	vi.stubEnv('ATTACHMENTS_DIR', attachments);

	loadSeed(t.db);
	owner = await seedUser(ctx, { totp: true });
	token = issueSession(ctx.db, clock(), {
		userId: owner.user.id,
		state: 'active',
		deviceLabel: 'Test device'
	}).token;
	writeAudit(ctx.db, NOW, { action: AUDIT_ACTIONS.logout, userId: owner.user.id });
	const run = rawInsert(t.sqlite, 'import_run', {
		source: 'excel',
		started_at: NOW.toISOString()
	});
	rawInsert(t.sqlite, 'import_row', {
		run_id: run,
		row_no: 1,
		raw_json: JSON.stringify({ note: 'Test, "row"\nwith é' })
	});
});

afterEach(() => {
	setAuthContext(undefined);
	vi.unstubAllEnvs();
	t.close();
});

function addAttachment(bytes: Buffer, options: { store?: boolean; path?: string } = {}) {
	const sha256 = sha256Hex(bytes);
	const storedPath = options.path ?? storedPathFor(sha256);
	if (options.store !== false) storeOriginal(attachments, sha256, bytes);
	rawInsert(t.sqlite, 'attachment', {
		sha256,
		filename: 'test.pdf',
		mime: 'application/pdf',
		size_bytes: bytes.length,
		stored_path: storedPath,
		source: 'refassist_pdf'
	});
	return storedPath;
}

const makeExport = () => createExport(t.sqlite, { attachmentsDir: attachments, now: NOW });
const bytesOf = async (stream: ReadableStream<Uint8Array>) =>
	Buffer.from(await new Response(stream).arrayBuffer());

async function unzip(stream = makeExport().stream) {
	const archive = openZip(await bytesOf(stream));
	const text = (name: string) => archive.read(name)!.toString('utf8');
	return {
		archive,
		text,
		manifest: JSON.parse(text('manifest.json')) as ExportManifest,
		data: JSON.parse(text('data.json')) as { tables: Record<string, Record<string, unknown>[]> }
	};
}

const tables = () =>
	t.sqlite
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'")
		.pluck()
		.all() as string[];
const count = (table: string) =>
	t.sqlite.prepare(`SELECT count(*) FROM "${table}"`).pluck().get() as number;
const tmpFiles = () => {
	const dir = join(dirname(t.file), 'export-tmp');
	return existsSync(dir) ? readdirSync(dir) : [];
};

describe('the export ZIP', () => {
	it('has a CSV and a data.json entry for every table, with every row', async () => {
		const { archive, text, data, manifest } = await unzip();
		expect(tables().length).toBeGreaterThan(15);
		expect(Object.keys(data.tables).sort()).toEqual(tables().sort());
		expect(Object.keys(manifest.tables).sort()).toEqual(tables().sort());
		for (const table of tables()) {
			expect(archive.names(), table).toContain(`csv/${table}.csv`);
			const [header, ...rows] = parseCsv(text(`csv/${table}.csv`));
			expect(header, table).toContain('id');
			expect(rows, table).toHaveLength(count(table));
			expect(data.tables[table], table).toHaveLength(count(table));
			expect(manifest.tables[table], table).toBe(count(table));
		}
		expect(count('venue_alias')).toBe(0);
		expect(text('csv/venue_alias.csv').split('\r\n')).toHaveLength(2);
	});

	it('includes soft-deleted rows, revisions, the audit log and the import rows', async () => {
		const { text, data } = await unzip();
		expect(data.tables.match.filter((row) => row.deleted_at !== null)).toHaveLength(1);
		for (const table of ['match_revision', 'audit_log', 'import_run', 'import_row']) {
			expect(data.tables[table].length, table).toBeGreaterThan(0);
		}
		const [header, ...rows] = parseCsv(text('csv/import_row.csv'));
		expect(rows[0][header.indexOf('raw_json')]).toBe(data.tables.import_row[0].raw_json);
		const matches = parseCsv(text('csv/match.csv'));
		expect(matches.slice(1).filter((row) => row[matches[0].indexOf('deleted_at')])).toHaveLength(1);
	});

	it('includes typed feedback with deleted entries and its history', async () => {
		const id = uuidv7();
		createFeedbackEntry(t.db, id, {
			entryDate: '2026-09-12',
			fromKind: 'self',
			fromName: null,
			type: 'tip',
			item: null,
			matchId: null,
			text: 'Test feedback'
		});
		softDeleteFeedbackEntry(t.db, id);
		const { text, data, manifest } = await unzip();
		expect(data.tables.feedback_entry).toHaveLength(1);
		expect(data.tables.feedback_entry[0].deleted_at).not.toBeNull();
		expect(manifest.tables.feedback_entry).toBe(1);
		expect(manifest.tables.feedback_entry_revision).toBe(2);
		expect(parseCsv(text('csv/feedback_entry.csv'))).toHaveLength(2);
		expect(parseCsv(text('csv/feedback_entry_revision.csv'))).toHaveLength(3);
	});

	it('lists every other file with its size and SHA-256', async () => {
		addAttachment(Buffer.from('%PDF test original'));
		const { archive, manifest } = await unzip();
		expect(manifest.files.map((file) => file.path).sort()).toEqual(
			archive
				.names()
				.filter((name) => name !== 'manifest.json')
				.sort()
		);
		for (const file of manifest.files) {
			const data = archive.read(file.path)!;
			expect(file.size, file.path).toBe(data.length);
			expect(file.sha256, file.path).toBe(sha256Hex(data));
		}
	});

	it('holds no password hash, TOTP secret, token hash or recovery code hash anywhere', async () => {
		const secrets = Object.entries(OMITTED_COLUMNS).flatMap(([table, columns]) =>
			columns.flatMap(
				(column) => t.sqlite.prepare(`SELECT "${column}" FROM "${table}"`).pluck().all() as string[]
			)
		);
		expect(secrets.length).toBeGreaterThanOrEqual(13);
		const { archive, manifest, data } = await unzip();
		for (const name of archive.names()) {
			const content = archive.read(name)!.toString('utf8');
			for (const secret of secrets) expect(content.includes(secret), name).toBe(false);
		}
		expect(manifest.omittedColumns.sort()).toEqual([
			'recovery_code.code_hash',
			'session.token_hash',
			'user.password_hash',
			'user.totp_secret_encrypted'
		]);
		expect(data.tables.user).toHaveLength(1);
		expect(data.tables.user[0]).not.toHaveProperty('password_hash');
	});

	it('knows about every column that looks like a secret', () => {
		// keyed hash of an IP address, and the hash of a migration file
		const safe = ['audit_log.ip_hash', '__drizzle_migrations.hash'];
		const omitted = Object.entries(OMITTED_COLUMNS).flatMap(([table, columns]) =>
			columns.map((column) => `${table}.${column}`)
		);
		const suspicious = tables().flatMap((table) =>
			(t.sqlite.pragma(`table_info("${table}")`) as { name: string }[])
				.filter((column) => /hash|secret|token|password/i.test(column.name))
				.map((column) => `${table}.${column.name}`)
		);
		expect(suspicious.filter((name) => !safe.includes(name)).sort()).toEqual(omitted.sort());
	});

	it('includes the stored originals and reports missing, changed and foreign paths', async () => {
		const fine = addAttachment(Buffer.from('%PDF fine'));
		const missing = addAttachment(Buffer.from('%PDF missing'), { store: false });
		const changed = addAttachment(Buffer.from('%PDF changed'));
		writeFileSync(join(attachments, changed), 'something else');
		writeFileSync(join(dirname(t.file), 'outside.txt'), 'not an attachment');
		addAttachment(Buffer.from('%PDF elsewhere'), { store: false, path: '../outside.txt' });

		const { archive, manifest } = await unzip();
		expect(archive.read(`attachments/${fine}`)?.toString()).toBe('%PDF fine');
		expect(archive.read(`attachments/${changed}`)?.toString()).toBe('something else');
		expect(archive.names().filter((name) => name.startsWith('attachments/'))).toHaveLength(2);
		expect(manifest.attachmentProblems).toEqual([
			{ storedPath: missing, problem: 'missing' },
			{ storedPath: changed, problem: 'hash_mismatch' },
			{ storedPath: '../outside.txt', problem: 'invalid_path' }
		]);
	});

	it('includes the original of a soft-deleted attachment row', async () => {
		const storedPath = addAttachment(Buffer.from('%PDF removed'));
		t.sqlite
			.prepare('UPDATE attachment SET deleted_at = ? WHERE stored_path = ?')
			.run(NOW.toISOString(), storedPath);

		const { archive, data, manifest } = await unzip();
		expect(archive.read(`attachments/${storedPath}`)?.toString()).toBe('%PDF removed');
		expect(data.tables.attachment.filter((row) => row.deleted_at !== null)).toHaveLength(1);
		expect(manifest.attachmentProblems).toEqual([]);
	});

	it('refuses more files than the ZIP holds before anything is streamed, leaving no copy', () => {
		const insert = t.sqlite.prepare(
			`INSERT INTO attachment (id, created_at, updated_at, sha256, filename, mime, size_bytes, stored_path, source)
			 VALUES (?, ?, ?, ?, 'test.pdf', 'application/pdf', 1, ?, 'refassist_pdf')`
		);
		t.sqlite.transaction(() => {
			for (let n = 0; n < ZIP_MAX_ENTRIES; n++) {
				const sha256 = n.toString(16).padStart(64, '0');
				insert.run(
					`test-${n}`,
					NOW.toISOString(),
					NOW.toISOString(),
					sha256,
					storedPathFor(sha256)
				);
			}
		})();

		expect(() => makeExport()).toThrow(/too large for one export ZIP/);
		expect(tmpFiles()).toEqual([]);
	}, 60_000);

	it('logs a stored file it cannot read for another reason than being absent', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const storedPath = addAttachment(Buffer.from('%PDF folder'), { store: false });
		mkdirSync(join(attachments, storedPath), { recursive: true });

		const { manifest } = await unzip();
		expect(manifest.attachmentProblems).toEqual([{ storedPath, problem: 'missing' }]);
		expect(logged).toHaveBeenCalledOnce();
		logged.mockRestore();
	});

	it('logs a failure halfway and removes the copy', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { stream } = makeExport();
		const stringify = vi.spyOn(JSON, 'stringify').mockImplementation(() => {
			throw new Error('boom');
		});
		try {
			await expect(bytesOf(stream)).rejects.toThrow('boom');
		} finally {
			stringify.mockRestore();
		}
		expect(logged).toHaveBeenCalledOnce();
		expect(tmpFiles()).toEqual([]);
		logged.mockRestore();
	});

	it('shows one state: what is written after the start is not in it', async () => {
		const { stream } = makeExport();
		writeAudit(ctx.db, NOW, { action: AUDIT_ACTIONS.logout, userId: owner.user.id });
		const { data } = await unzip(stream);
		expect(data.tables.audit_log).toHaveLength(count('audit_log') - 1);
	});

	it('is handed out in several chunks and named after the Amsterdam date', async () => {
		const { stream, filename } = createExport(t.sqlite, {
			attachmentsDir: attachments,
			now: new Date('2026-12-24T23:30:00.000Z')
		});
		expect(filename).toBe('knhb-export-2026-12-25.zip');
		const reader = stream.getReader();
		let chunks = 0;
		while (!(await reader.read()).done) chunks += 1;
		expect(chunks).toBeGreaterThan(tables().length);
	});

	it('refuses an in-memory database', () => {
		const memory = createTestDb();
		expect(() => createExport(memory.sqlite, { attachmentsDir: attachments, now: NOW })).toThrow(
			/in-memory/
		);
		memory.close();
	});
});

describe('the temporary copy of the database', () => {
	it('is gone after the download, and after a cancelled one', async () => {
		const first = makeExport();
		expect(tmpFiles()).toHaveLength(1);
		await bytesOf(first.stream);
		expect(tmpFiles()).toEqual([]);

		const second = makeExport();
		const reader = second.stream.getReader();
		await reader.read();
		await reader.cancel();
		expect(tmpFiles()).toEqual([]);
	});

	it('left by a crash is swept at start, and by the next export when older than an hour', async () => {
		const dir = join(dirname(t.file), 'export-tmp');
		mkdirSync(dir, { recursive: true });
		const stale = join(dir, 'export-stale.db');
		const recent = join(dir, 'export-recent.db');
		writeFileSync(stale, 'x');
		writeFileSync(recent, 'x');
		const past = new Date(Date.now() - 2 * 3_600_000);
		utimesSync(stale, past, past);

		await bytesOf(makeExport().stream);
		expect(tmpFiles()).toEqual(['export-recent.db']);
		sweepExportLeftovers(t.file);
		expect(tmpFiles()).toEqual([]);

		rmSync(dir, { recursive: true });
		expect(() => sweepExportLeftovers(t.file)).not.toThrow();
	});
});

describe('POST /export/download', () => {
	const run = (options: FakeEventOptions) =>
		(POST as (event: unknown) => Response | Promise<Response>)(
			fakeEvent({ method: 'POST', path: '/export/download', ...options }).event
		);

	it.each(['anonymous', 'pending', 'enrol'] as const)('refuses a %s session', async (level) => {
		const response = await run({ locals: { level, user: owner.user as never } });
		expect(response.status).toBe(401);
		expect(response.headers.get('content-language')).toBe('nl');
		expect(await response.text()).toBe(nl.error.responses.unauthorized);
		expect(auditRows(ctx, 'data.export')).toEqual([]);
		expect(tmpFiles()).toEqual([]);
	});

	it('streams an attachment that is not stored, and audits it exactly once', async () => {
		const resolved = resolveSession(ctx, token);
		const response = await run({
			locals: { level: resolved.level, user: resolved.user, session: resolved.session }
		});
		expect(response.status).toBe(200);
		expect(Object.fromEntries(response.headers)).toMatchObject({
			'content-type': 'application/zip',
			'content-disposition': 'attachment; filename="knhb-export-2026-12-24.zip"',
			'cache-control': 'no-store'
		});
		expect(response.body).toBeInstanceOf(ReadableStream);
		const { data } = await unzip(response.body!);

		const rows = auditRows(ctx, 'data.export');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			userId: owner.user.id,
			ipHash: hashIp(ctx.config, '203.0.113.10'),
			entity: null,
			entityId: null,
			detailJson: null
		});
		// the export shows that it was taken
		expect(data.tables.audit_log.map((row) => row.action)).toContain('data.export');
	});

	it('goes back to the page when the export cannot be prepared', async () => {
		// a file where the folder for the temporary copy belongs
		writeFileSync(join(dirname(t.file), 'export-tmp'), '');
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const resolved = resolveSession(ctx, token);
		await expect(
			(async () =>
				run({
					locals: { level: resolved.level, user: resolved.user, session: resolved.session }
				}))()
		).rejects.toMatchObject({ status: 303, location: '/exporteren?mislukt=1' });
		expect(logged).toHaveBeenCalledOnce();
		logged.mockRestore();
	});
});

describe('the export page', () => {
	const load = (locals: object, query = '') =>
		(pageLoad as (event: unknown) => unknown)({
			locals,
			url: new URL(`https://app.test/export${query}`)
		});

	it('redirects without a full session', () => {
		expect(() => load({ level: 'pending' })).toThrow(expect.objectContaining({ status: 303 }));
	});

	it('posts to the download route and says in Dutch when the last attempt failed', () => {
		const page = (query?: string) =>
			render(ExportPage, { props: { data: load({ level: 'full' }, query) as never } }).body;

		expect(page()).toMatch(/<form method="POST" action="[^"]*exporteren\/downloaden"/);
		expect(page()).not.toContain(nl.dataExport.failed);
		expect(page('?mislukt=1')).toContain(nl.dataExport.failed);
	});
});
