// The pages of the Excel importer and of the bulk edit, called the way SvelteKit calls them: their
// load functions and form actions, with a fake event, on a real migrated database. The guard in
// hooks.server.ts is covered by route-enumeration.test.ts; this checks what the routes themselves
// answer: the second owner check, the Dutch refusals, the redirects, and that nothing is written
// before the owner confirms. Workbooks are built in code and every name is fictional.

import { ACTION } from '../../src/lib/urls';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	actions as bulkActions,
	load as bulkLoad
} from '../../src/routes/(app)/matches/bulk/+page.server';
import {
	actions as uploadActions,
	load as uploadLoad
} from '../../src/routes/(app)/import/excel/+page.server';
import {
	actions as runActions,
	load as runLoad
} from '../../src/routes/(app)/import/excel/[runId]/+page.server';
import RunPage from '../../src/routes/(app)/import/excel/[runId]/+page.svelte';
import { load as reportLoad } from '../../src/routes/(app)/import/excel/[runId]/report/+page.server';
import { nl } from '../../src/lib/i18n/nl';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { createMatch, updateMatch } from '../../src/lib/server/db/matches';
import { createPerson, findOrCreateSeason } from '../../src/lib/server/import/entities';
import { nameRefId } from '../../src/lib/server/import/execute';
import { MAX_XLSX_BYTES } from '../../src/lib/server/import/limits';
import { createUploadRun } from '../../src/lib/server/import/runs';
import { storedPathFor } from '../../src/lib/server/import/storage';
import { uuidv7 } from '../../src/lib/uuid';
import { seedUser, testConfig } from '../helpers/auth';
import { createExcelEnv, type ExcelEnv } from '../helpers/excel-env';
import {
	nationalSheet,
	smallWorkbook,
	standardWorkbook,
	type RowSpec
} from '../helpers/excel-fixture';
import { fakeEvent } from '../helpers/event';
import { buildFormPdf } from '../helpers/refassist-pdf';
import { buildXlsx } from '../helpers/xlsx';

let env: ExcelEnv;
let owner: App.Locals;
beforeEach(async () => {
	env = createExcelEnv();
	const auth = createAuthContext({ db: env.t.db, config: testConfig(), now: env.ctx.now });
	setAuthContext(auth);
	vi.stubEnv('ATTACHMENTS_DIR', env.dir);
	const seeded = await seedUser(auth);
	owner = {
		level: 'full',
		user: { id: seeded.user.id, email: seeded.email, totpEnabled: true },
		session: null
	};
});
afterEach(() => {
	setAuthContext(undefined);
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	env.close();
});

type Row = Record<string, unknown>;
const ANONYMOUS: App.Locals = { level: 'anonymous', user: null, session: null };
const HALF_LOGGED_IN: App.Locals = { ...ANONYMOUS, level: 'pending' };

// --- Calling a route -----------------------------------------------------------------------------

interface CallOptions {
	path: string;
	locals?: App.Locals;
	params?: Record<string, string>;
	fields?: Array<[string, string | File]>;
	headers?: Record<string, string>;
}

/** A fake event whose request is a multipart POST with the given fields. */
function post(options: CallOptions) {
	const { event } = fakeEvent({
		method: 'POST',
		path: options.path,
		locals: options.locals ?? owner,
		headers: options.headers
	});
	const body = new FormData();
	for (const [name, value] of options.fields ?? []) body.append(name, value);
	const request = new Request(event.url, { method: 'POST', body, headers: options.headers });
	return Object.assign(event, { request, params: options.params ?? {} });
}

function get(options: Omit<CallOptions, 'fields'>) {
	const { event } = fakeEvent({ path: options.path, locals: options.locals ?? owner });
	return Object.assign(event, { params: options.params ?? {} });
}

type Settled =
	| { kind: 'redirect'; status: number; location: string }
	| { kind: 'http-error'; status: number; message: string }
	| { kind: 'failure'; status: number; data: Record<string, unknown> }
	| { kind: 'value'; value: Record<string, unknown> };

/** What a load or action ended in: a redirect, an HTTP error, a form failure or a plain result. */
async function settle(call: () => unknown): Promise<Settled> {
	try {
		const result = (await call()) as Record<string, unknown> | undefined;
		if (result && typeof result.status === 'number' && 'data' in result) {
			return {
				kind: 'failure',
				status: result.status,
				data: (result.data ?? {}) as Record<string, unknown>
			};
		}
		return { kind: 'value', value: (result ?? {}) as Record<string, unknown> };
	} catch (thrown) {
		if (isRedirect(thrown)) {
			return { kind: 'redirect', status: thrown.status, location: thrown.location };
		}
		if (isHttpError(thrown)) {
			return { kind: 'http-error', status: thrown.status, message: thrown.body.message };
		}
		throw thrown;
	}
}

/** The plain result of a load, failing the test when it ended any other way. */
function valueOf(result: Settled): Record<string, unknown> {
	expect(result.kind).toBe('value');
	return (result as { value: Record<string, unknown> }).value;
}

/** The message of a form failure, failing the test when the call ended any other way. */
function messageOf(result: Settled): string {
	expect(result.kind).toBe('failure');
	return String((result as { data: Record<string, unknown> }).data.message);
}

const upload = (event: ReturnType<typeof post>) =>
	settle(() => (uploadActions[ACTION.upload] as (e: never) => unknown)(event as never));
const runAction = (
	name: 'confirm' | 'refresh' | 'discard' | 'undo',
	event: ReturnType<typeof post>
) => settle(() => (runActions[ACTION[name]] as (e: never) => unknown)(event as never));

const xlsxFile = (bytes: Uint8Array, name = 'sheet.xlsx') => new File([bytes as BlobPart], name);

const row = (partner: string, extra: RowSpec = {}): RowSpec => ({
	partner,
	self: 7,
	partnerGrade: 8,
	cijfer: 7.5,
	green: 0,
	yellow: 0,
	red: 0,
	...extra
});
const book = (...rows: RowSpec[]) =>
	smallWorkbook((sheet) => {
		sheet.season('2024/2025');
		for (const spec of rows) sheet.match(spec);
	});

/** Uploads through the route and returns the id of the run it created. */
async function uploadRun(bytes: Uint8Array = book(row('Anna Test'), row('Bram Voorbeeld'))) {
	const result = await upload(post({ path: '/import/excel', fields: [['file', xlsxFile(bytes)]] }));
	expect(result).toMatchObject({ kind: 'redirect', status: 303 });
	const location = (result as { location: string }).location;
	return location.replace('/importeren/excel/', '');
}

const runEvent = (runId: string, fields: Array<[string, string]> = [], locals = owner) =>
	post({ path: `/import/excel/${runId}`, params: { runId }, fields, locals });
const runLoadOf = (runId: string, query = '', locals = owner) => {
	const event = get({ path: `/import/excel/${runId}${query}`, params: { runId }, locals });
	return settle(() => (runLoad as (e: never) => unknown)(event as never));
};

// --- The upload page -----------------------------------------------------------------------------

describe('the upload page', () => {
	it('sends anyone but a fully logged-in owner away, and refuses their upload', async () => {
		for (const locals of [ANONYMOUS, HALF_LOGGED_IN]) {
			const page = get({ path: '/import/excel', locals });
			expect(await settle(() => (uploadLoad as (e: never) => unknown)(page as never))).toEqual({
				kind: 'redirect',
				status: 303,
				location: '/inloggen'
			});
			const refused = await upload(
				post({
					path: '/import/excel',
					locals,
					fields: [['file', xlsxFile(book(row('Anna Test')))]]
				})
			);
			expect(refused).toMatchObject({
				kind: 'failure',
				status: 403,
				data: { message: nl.importExcel.upload.unauthorised }
			});
		}
		expect(env.count('import_run')).toBe(0);
	});

	it('answers a request without a usable file in Dutch and writes nothing', async () => {
		const cases: Array<[string, Array<[string, string | File]>]> = [
			['no field at all', []],
			['an empty file', [['file', new File([], 'leeg.xlsx')]]],
			['text where a file belongs', [['file', 'geen bestand']]]
		];
		for (const [label, fields] of cases) {
			const result = await upload(post({ path: '/import/excel', fields }));
			expect(result, label).toMatchObject({
				kind: 'failure',
				status: 400,
				data: { message: nl.importExcel.upload.noFile }
			});
		}
		expect(env.count('import_run')).toBe(0);
	});

	it('refuses a body that says it is too big without reading it', async () => {
		const event = post({
			path: '/import/excel',
			fields: [['file', xlsxFile(book(row('Anna Test')))]],
			headers: { 'content-length': String(MAX_XLSX_BYTES + 128 * 1024 + 1) }
		});
		const read = vi.spyOn(event.request, 'formData');
		const result = await upload(event);
		expect(result).toMatchObject({ kind: 'failure', status: 400 });
		expect(messageOf(result)).toContain('5 MB');
		expect(read).not.toHaveBeenCalled();
		expect(env.count('import_run')).toBe(0);
	});

	it('refuses a file over 5 MB although the request did not announce its size', async () => {
		const big = new File([new Uint8Array(MAX_XLSX_BYTES + 1)], 'groot.xlsx');
		const result = await upload(post({ path: '/import/excel', fields: [['file', big]] }));
		expect(result).toMatchObject({ kind: 'failure', status: 400 });
		expect(messageOf(result)).toContain('5 MB');
		expect(env.count('import_run')).toBe(0);
		expect(existsSync(join(env.dir, 'xlsx'))).toBe(false);
	});

	it('explains a refused workbook in Dutch and stores neither the file nor a run', async () => {
		const notAWorkbook = await upload(
			post({
				path: '/import/excel',
				fields: [['file', xlsxFile(new TextEncoder().encode('%PDF-1.7 geen werkmap'))]]
			})
		);
		expect(notAWorkbook).toMatchObject({
			kind: 'failure',
			status: 400,
			data: { message: nl.importExcel.errors.not_xlsx }
		});

		const wrongSheets = buildXlsx([{ name: 'Blad1', rows: [['a', 'b']] }]);
		const missing = await upload(
			post({ path: '/import/excel', fields: [['file', xlsxFile(wrongSheets)]] })
		);
		expect(missing).toMatchObject({
			kind: 'failure',
			status: 400,
			data: { message: 'In het bestand staat geen blad Nationaal of Internationaal.' }
		});

		const wrongName = await upload(
			post({
				path: '/import/excel',
				fields: [['file', xlsxFile(book(row('Anna Test')), 'wedstrijden.pdf')]]
			})
		);
		expect(wrongName).toMatchObject({
			kind: 'failure',
			status: 400,
			data: { message: nl.importExcel.errors.not_xlsx }
		});

		expect(env.count('import_run')).toBe(0);
		expect(env.count('import_row')).toBe(0);
		expect(existsSync(join(env.dir, 'xlsx'))).toBe(false);
	});

	it('records the run for the owner and sends them to the preview, with no match written', async () => {
		const bytes = book(row('Anna Test'), row('Bram Voorbeeld'));
		const runId = await uploadRun(bytes);

		const run = env.rows<Row>('SELECT * FROM import_run WHERE id = ?', runId)[0];
		expect(run).toMatchObject({
			source: 'excel',
			status: 'previewed',
			filename: 'sheet.xlsx',
			created_by: owner.user!.id,
			rows_total: 2
		});
		expect(existsSync(join(env.dir, storedPathFor(run.file_sha256 as string, 'xlsx')))).toBe(true);
		expect(env.snapshot()).toMatchObject({ match: 0, person: 0, attachment: 0, match_revision: 0 });
	});

	it('lists the Excel runs only, newest first, with the limit it enforces', async () => {
		const pdf = await createUploadRun(env.ctx, [
			{
				name: 'self.pdf',
				bytes: buildFormPdf({
					kind: 'self',
					template: 'T2',
					author: 'Test Umpire',
					people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' }
				})
			}
		]);
		const first = await uploadRun(book(row('Anna Test')));
		const second = await uploadRun(book(row('Bram Voorbeeld')));

		const page = get({ path: '/import/excel' });
		const data = (await settle(() => (uploadLoad as (e: never) => unknown)(page as never))) as {
			kind: 'value';
			value: { runs: Array<{ id: string; status: string; filename: string }>; maxMb: number };
		};
		expect(data.value.maxMb).toBe(5);
		expect(data.value.runs.map((entry) => entry.id)).toEqual([second, first]);
		expect(data.value.runs.map((entry) => entry.id)).not.toContain(pdf.runId);
		expect(data.value.runs[0]).toMatchObject({ status: 'previewed', filename: 'sheet.xlsx' });
	});
});

// --- The run page --------------------------------------------------------------------------------

describe('the run page: load', () => {
	it('puts a match that could be linked, but is not, among the choices to make', async () => {
		const now = env.ctx.now().toISOString();
		createMatch(
			env.t.db,
			{
				seasonId: findOrCreateSeason(env.t.db, '2024-2025', now),
				scope: 'national',
				matchDate: '2024-09-15',
				partnerId: createPerson(env.t.db, 'a. Test', now).id,
				status: 'played',
				source: 'refassist'
			},
			{ now: () => now }
		);
		const runId = await uploadRun(book(row('Anna Test')));

		const data = valueOf(await runLoadOf(runId));
		const { body } = render(RunPage, { props: { data, form: null } as never });

		expect(body).toContain('id="decisions-heading"');
		expect(body).not.toContain('id="automatic-heading"');
	});

	it('says in Dutch which data sheet the file does not have', async () => {
		const onlyNational = buildXlsx([
			nationalSheet().season('2024/2025').match({ partner: 'Anna Test', self: 8 }).toSheet()
		]);
		const runId = await uploadRun(onlyNational);

		const data = valueOf(await runLoadOf(runId));
		const { body } = render(RunPage, { props: { data, form: null } as never });

		expect(body).toContain('Het blad Internationaal staat niet in het bestand');
		expect(body).not.toContain('Het blad Nationaal staat niet in het bestand');
	});

	it('sends a visitor that is not the owner to the login page', async () => {
		const runId = await uploadRun();
		for (const locals of [ANONYMOUS, HALF_LOGGED_IN]) {
			expect(await runLoadOf(runId, '', locals)).toEqual({
				kind: 'redirect',
				status: 303,
				location: '/inloggen'
			});
		}
	});

	it('says 404 in Dutch for an id that is not a run id, an unknown run and a PDF run', async () => {
		const pdf = await createUploadRun(env.ctx, [
			{
				name: 'self.pdf',
				bytes: buildFormPdf({
					kind: 'self',
					template: 'T2',
					author: 'Test Umpire',
					people: { umpire1: 'Test Partner', umpire2: 'Test Umpire', coach: 'Test Coach' }
				})
			}
		]);
		for (const id of ['not-an-id', "1' OR '1'='1", uuidv7(), pdf.runId]) {
			expect(await runLoadOf(id), id).toEqual({
				kind: 'http-error',
				status: 404,
				message: nl.import.run.notFound
			});
		}
	});

	it('shows the preview with its counts and writes nothing', async () => {
		const runId = await uploadRun(standardWorkbook());
		const data = valueOf(await runLoadOf(runId));
		expect(data.previewing).toBe(true);
		expect(data.staleChoice).toBe(false);
		expect(data.run).toMatchObject({ id: runId, status: 'previewed', filename: 'sheet.xlsx' });
		expect(data.totals).toMatchObject({ rows: 30, created: 30, failed: 0, tournamentGrades: 1 });
		expect(data.rows).toHaveLength(30);
		expect(data.names).toEqual([]); // every name is new and has nothing to choose from
		expect(env.snapshot()).toMatchObject({ match: 0, person: 0, tournament_grade: 0 });
	});

	it('falls back to the safe default when the address carries a choice that no longer fits', async () => {
		env.importWorkbook(book(row('Anna Test')));
		const runId = await uploadRun(book(row('Anna Test'), row('Anna Tets')));
		const stranger = '0190c0de-0000-7000-8000-000000000000';

		const data = valueOf(
			await runLoadOf(runId, `?name.${nameRefId('person', 'Anna Tets')}=${stranger}`)
		);
		expect(data.staleChoice).toBe(true);
		// The default preview: the typo is offered as a candidate and defaults to a new person.
		expect(data.names).toEqual([
			expect.objectContaining({ printed: 'Anna Tets', choice: 'new', kind: 'person' })
		]);
		const [offered] = data.names as Array<{ candidates: Array<{ displayName: string }> }>;
		expect(offered.candidates.map((candidate) => candidate.displayName)).toEqual(['Anna Test']);
		expect(env.count('person')).toBe(1);
	});

	it('shows a closed run as it was reported, without computing a preview', async () => {
		const runId = await uploadRun();
		await runAction('confirm', runEvent(runId));
		const data = valueOf(await runLoadOf(runId));
		expect(data).toMatchObject({
			previewing: false,
			run: { status: 'applied', counts: { created: 2, failed: 0 } },
			totals: { created: 2 },
			decisionRows: []
		});
		expect(data.rows).toHaveLength(2);
	});
});

describe('the run page: actions', () => {
	it('refuses every action of someone who is not the owner and changes nothing', async () => {
		const runId = await uploadRun();
		for (const locals of [ANONYMOUS, HALF_LOGGED_IN]) {
			for (const name of ['confirm', 'refresh', 'discard', 'undo'] as const) {
				expect(await runAction(name, runEvent(runId, [], locals)), name).toMatchObject({
					kind: 'failure',
					status: 403,
					data: { message: nl.import.run.unauthorised }
				});
			}
		}
		expect(env.count('match')).toBe(0);
		expect(env.rows<Row>('SELECT status FROM import_run WHERE id = ?', runId)).toEqual([
			{ status: 'previewed' }
		]);
	});

	it('refuses an action on an id that is not a run id', async () => {
		for (const name of ['confirm', 'refresh', 'discard', 'undo'] as const) {
			await expect(runAction(name, runEvent('nope')), name).resolves.toMatchObject({
				kind: 'http-error',
				status: 404
			});
		}
	});

	it('confirms: writes the matches once, sends the owner back, and refuses a second confirm', async () => {
		const runId = await uploadRun();
		expect(await runAction('confirm', runEvent(runId))).toEqual({
			kind: 'redirect',
			status: 303,
			location: `/importeren/excel/${runId}`
		});
		expect(env.count('match')).toBe(2);
		expect(env.rows<Row>('SELECT status, created_by FROM import_run WHERE id = ?', runId)).toEqual([
			{ status: 'applied', created_by: owner.user!.id }
		]);
		const audit = env.rows<Row>("SELECT user_id FROM audit_log WHERE action = 'import.applied'");
		expect(audit).toEqual([{ user_id: owner.user!.id }]);

		const again = await runAction('confirm', runEvent(runId));
		expect(again).toMatchObject({
			kind: 'failure',
			status: 409,
			data: { message: nl.import.run.alreadyClosed }
		});
		expect(env.count('match')).toBe(2);
	});

	it('confirms with the choice the owner made on the page', async () => {
		env.importWorkbook(book(row('Anna Test')));
		const anna = env.rows<Row>("SELECT id FROM person WHERE display_name = 'Anna Test'")[0]
			.id as string;
		const runId = await uploadRun(book(row('Anna Test'), row('Anna Tets')));

		await runAction(
			'confirm',
			runEvent(runId, [[`name.${nameRefId('person', 'Anna Tets')}`, anna]])
		);
		expect(env.count('person')).toBe(1);
		expect(env.rows<Row>('SELECT alias FROM person_alias')).toEqual([{ alias: 'Anna Tets' }]);
	});

	it('answers a confirm with a choice that no longer fits with a message, and writes nothing', async () => {
		env.importWorkbook(book(row('Anna Test')));
		const runId = await uploadRun(book(row('Anna Test'), row('Anna Tets')));
		const before = env.snapshot();

		const result = await runAction(
			'confirm',
			runEvent(runId, [
				[`name.${nameRefId('person', 'Anna Tets')}`, '0190c0de-0000-7000-8000-000000000000']
			])
		);
		expect(result).toMatchObject({
			kind: 'failure',
			status: 400,
			data: { message: nl.import.run.staleChoice }
		});
		expect(env.snapshot()).toEqual(before);
		expect(env.rows<Row>('SELECT status FROM import_run WHERE id = ?', runId)).toEqual([
			{ status: 'previewed' }
		]);
	});

	it('refreshes the preview with the choices in the address, and without them plainly', async () => {
		const runId = await uploadRun();
		const person = uuidv7();
		const ref = nameRefId('person', 'Anna Tets');
		expect(
			await runAction(
				'refresh',
				runEvent(runId, [
					[`name.${ref}`, person],
					['junk', 'x']
				])
			)
		).toEqual({
			kind: 'redirect',
			status: 303,
			location: `/importeren/excel/${runId}?naam.${ref}=${person}`
		});
		expect(await runAction('refresh', runEvent(runId, [[`name.${ref}`, 'new']]))).toEqual({
			kind: 'redirect',
			status: 303,
			location: `/importeren/excel/${runId}?naam.${ref}=nieuw`
		});
		expect(env.count('match')).toBe(0);
	});

	it('discards a preview, keeps its rows, and refuses to discard it twice', async () => {
		const runId = await uploadRun();
		expect(await runAction('discard', runEvent(runId))).toMatchObject({
			kind: 'redirect',
			status: 303
		});
		expect(env.rows<Row>('SELECT status FROM import_run WHERE id = ?', runId)).toEqual([
			{ status: 'discarded' }
		]);
		expect(env.count('import_row')).toBeGreaterThan(0);
		expect(env.count('match')).toBe(0);
		expect(await runAction('discard', runEvent(runId))).toMatchObject({
			kind: 'failure',
			status: 409,
			data: { message: nl.import.run.alreadyClosed }
		});
		// A discarded run can no longer be confirmed.
		expect(await runAction('confirm', runEvent(runId))).toMatchObject({
			kind: 'failure',
			status: 409
		});
		expect(env.count('match')).toBe(0);
	});

	it('undoes an applied run, hides its matches, and refuses a run that is not applied', async () => {
		const runId = await uploadRun();
		expect(await runAction('undo', runEvent(runId))).toMatchObject({
			kind: 'failure',
			status: 409,
			data: { message: nl.import.run.alreadyClosed }
		});

		await runAction('confirm', runEvent(runId));
		expect(await runAction('undo', runEvent(runId))).toEqual({
			kind: 'value',
			value: { undone: 2 }
		});
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.count('match')).toBe(2); // hidden, not deleted
		expect(await runAction('undo', runEvent(runId))).toMatchObject({
			kind: 'failure',
			status: 409
		});
	});

	it('reports how many matches block an undo after they were changed, and undoes nothing', async () => {
		const runId = await uploadRun();
		await runAction('confirm', runEvent(runId));
		const id = env.rows<Row>('SELECT id FROM match ORDER BY external_id LIMIT 1')[0].id as string;
		updateMatch(env.t.db, id, { discipline: 'outdoor' }, { now: () => '2026-09-20T10:00:00.000Z' });

		expect(await runAction('undo', runEvent(runId))).toMatchObject({
			kind: 'failure',
			status: 409,
			data: { blocked: 1 }
		});
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(2);
		expect(env.rows<Row>('SELECT status FROM import_run WHERE id = ?', runId)).toEqual([
			{ status: 'applied' }
		]);
	});
});

// --- The report ----------------------------------------------------------------------------------

describe('the verification report page', () => {
	const reportOf = (runId: string, locals = owner) =>
		settle(() =>
			(reportLoad as (e: never) => unknown)(
				get({ path: `/import/excel/${runId}/report`, params: { runId }, locals }) as never
			)
		);

	it('is for the owner only and says 404 for ids that are not an Excel run', async () => {
		const runId = await uploadRun();
		expect(await reportOf(runId, ANONYMOUS)).toMatchObject({
			kind: 'redirect',
			location: '/inloggen'
		});
		for (const id of ['x', uuidv7()]) {
			expect(await reportOf(id), id).toEqual({
				kind: 'http-error',
				status: 404,
				message: nl.import.run.notFound
			});
		}
	});

	it('has no report for a preview or an undone run, and a report for an applied one', async () => {
		const runId = await uploadRun(standardWorkbook());
		expect(await reportOf(runId)).toEqual({ kind: 'value', value: { runId, report: null } });

		await runAction('confirm', runEvent(runId));
		const applied = valueOf(await reportOf(runId));
		expect(applied.runId).toBe(runId);
		expect(applied.report).toBeTruthy();
		expect(JSON.stringify(applied.report)).toContain('Nationaal!B3:B21');

		await runAction('undo', runEvent(runId));
		expect(await reportOf(runId)).toEqual({ kind: 'value', value: { runId, report: null } });
	});
});

// --- The bulk edit page --------------------------------------------------------------------------

describe('the bulk edit page', () => {
	function importedMatches(count = 3): string[] {
		env.importWorkbook(book(...Array.from({ length: count }, (_, i) => row(`Partner ${i + 1}`))));
		return env
			.rows<Row>('SELECT id FROM match ORDER BY external_id')
			.map((entry) => entry.id as string);
	}

	const bulk = (fields: Array<[string, string]>, query = '', locals = owner) => {
		const event = post({ path: `/matches/bulk${query}`, fields, locals });
		return settle(() => (bulkActions[ACTION.apply] as (e: never) => unknown)(event as never));
	};
	const bulkPage = (query = '', locals = owner) =>
		settle(() =>
			(bulkLoad as (e: never) => unknown)(get({ path: `/matches/bulk${query}`, locals }) as never)
		);

	it('is for the owner only, for the page and for the action', async () => {
		const ids = importedMatches(1);
		for (const locals of [ANONYMOUS, HALF_LOGGED_IN]) {
			expect(await bulkPage('', locals)).toEqual({
				kind: 'redirect',
				status: 303,
				location: '/inloggen'
			});
			expect(
				await bulk(
					[
						['ids', ids[0]],
						['discipline', 'outdoor']
					],
					'',
					locals
				)
			).toMatchObject({
				kind: 'failure',
				status: 403,
				data: { message: nl.bulk.errors.unauthorised }
			});
		}
		expect(env.rows<Row>('SELECT discipline FROM match')).toEqual([{ discipline: null }]);
	});

	it('changes the selected matches, and goes back to the same list with the result in the address', async () => {
		const [a, b] = importedMatches(3);
		const result = await bulk(
			[
				['ids', a],
				['ids', b],
				['discipline', 'indoor'],
				['competition', '  Hoofdklasse Zaal  ']
			],
			'?season=x&scope=national&source=excel&empty=1&page=2&done=9.9&other=1'
		);
		expect(result).toEqual({
			kind: 'redirect',
			status: 303,
			location:
				'/wedstrijden/bulkbewerken?seizoen=x&niveau=landelijk&bron=excel&leeg=1&pagina=2&klaar=2.2'
		});
		expect(env.rows<Row>('SELECT discipline FROM match WHERE id IN (?, ?)', a, b)).toEqual([
			{ discipline: 'indoor' },
			{ discipline: 'indoor' }
		]);
		expect(env.count('match', "WHERE discipline = 'indoor'")).toBe(2);
		expect(env.rows<Row>('SELECT name FROM competition')).toEqual([{ name: 'Hoofdklasse Zaal' }]);
		expect(env.count('audit_log', "WHERE action = 'match.bulk_edit'")).toBe(1);
		expect(env.rows<Row>("SELECT user_id FROM audit_log WHERE action = 'match.bulk_edit'")).toEqual(
			[{ user_id: owner.user!.id }]
		);
	});

	it('leaves a discipline as it is when the owner only fills in a competition, and the reverse', async () => {
		const [a, b] = importedMatches(2);
		await bulk([
			['ids', a],
			['discipline', ''],
			['competition', 'Overgangsklasse']
		]);
		await bulk([
			['ids', b],
			['discipline', 'outdoor'],
			['competition', '   ']
		]);
		expect(
			env.rows<Row>(
				'SELECT discipline, competition_id IS NOT NULL AS has_comp FROM match WHERE id IN (?, ?) ORDER BY external_id',
				a,
				b
			)
		).toEqual([
			{ discipline: null, has_comp: 1 },
			{ discipline: 'outdoor', has_comp: 0 }
		]);
	});

	it.each<[string, (ids: string[]) => Array<[string, string]>, string, string]>([
		['an empty selection', () => [['discipline', 'outdoor']], 'no_selection', 'wedstrijdlijst'],
		[
			'a discipline that is not on the form',
			(ids) => [
				['ids', ids[0]],
				['discipline', 'beach']
			],
			'bad_discipline',
			'discipline'
		],
		[
			'nothing to change',
			(ids) => [
				['ids', ids[0]],
				['discipline', ''],
				['competition', '']
			],
			'no_change',
			'discipline'
		],
		[
			'an id that is not a match id',
			() => [
				['ids', "1' OR '1'='1"],
				['discipline', 'outdoor']
			],
			'bad_id',
			'wedstrijdlijst'
		],
		[
			'a match that does not exist (and the real ones with it)',
			(ids) => [
				['ids', ids[0]],
				['ids', '0190c0de-0000-7000-8000-000000000000'],
				['discipline', 'outdoor']
			],
			'unknown_ids',
			'wedstrijdlijst'
		],
		[
			'a competition name over the limit',
			(ids) => [
				['ids', ids[0]],
				['competition', 'x'.repeat(121)]
			],
			'bad_competition',
			'competition'
		],
		[
			'a competition name far over the limit',
			(ids) => [
				['ids', ids[0]],
				['competition', 'x'.repeat(500)]
			],
			'bad_competition',
			'competition'
		],
		[
			'more matches than one request may change',
			() => [
				...Array.from({ length: 201 }, (): [string, string] => ['ids', uuidv7()]),
				['discipline', 'outdoor']
			],
			'too_many',
			'wedstrijdlijst'
		],
		[
			'a selection so large that the form itself is refused',
			() => [
				...Array.from({ length: 250 }, (): [string, string] => ['ids', uuidv7()]),
				['discipline', 'outdoor']
			],
			'too_many',
			'wedstrijdlijst'
		]
	])(
		'refuses %s with a message, names the field, and changes nothing',
		async (_label, fieldsOf, code, field) => {
			const ids = importedMatches(2);
			const before = fingerprintOfMatches();
			const result = await bulk(fieldsOf(ids));
			expect(result).toMatchObject({ kind: 'failure', status: 400, data: { field } });
			const message = messageOf(result);
			expect(message).toBe(
				nl.bulk.errors[code as keyof typeof nl.bulk.errors].replace(
					'{max}',
					code === 'too_many' ? '200' : '120'
				)
			);
			expect(fingerprintOfMatches()).toEqual(before);
			expect(env.count('audit_log', "WHERE action = 'match.bulk_edit'")).toBe(0);
		}
	);

	function fingerprintOfMatches() {
		return {
			matches: JSON.stringify(env.rows('SELECT * FROM match ORDER BY rowid')),
			revisions: env.count('match_revision'),
			competitions: env.count('competition')
		};
	}

	it('hands back what the owner filled in, and only what the form can produce', async () => {
		const ids = importedMatches(2);
		const result = (await bulk([
			['ids', ids[0]],
			['ids', ids[1]],
			['discipline', 'beach'],
			['competition', 'Hoofdklasse']
		])) as { data: Record<string, unknown> };
		expect(result.data).toMatchObject({
			ids,
			discipline: '', // not a value of the select: not echoed
			competition: 'Hoofdklasse'
		});
	});

	it('treats a body that is not a form as an empty selection', async () => {
		importedMatches(1);
		const { event } = fakeEvent({ method: 'POST', path: '/matches/bulk', locals: owner });
		const request = new Request(event.url, {
			method: 'POST',
			body: '{"ids":[1]}',
			headers: { 'content-type': 'application/json' }
		});
		const result = await settle(() =>
			(bulkActions[ACTION.apply] as (e: never) => unknown)(
				Object.assign(event, { request }) as never
			)
		);
		expect(result).toMatchObject({
			kind: 'failure',
			status: 400,
			data: { message: nl.bulk.errors.no_selection }
		});
	});

	it('reads the result of the last edit from the address, and only a result that has the right shape', async () => {
		importedMatches(1);
		const doneOf = async (done: string) => valueOf(await bulkPage(`?done=${done}`)).done;
		expect(await doneOf('2.3')).toEqual({ changed: 2, selected: 3 });
		expect(await doneOf('0.5')).toEqual({ changed: 0, selected: 5 });
		for (const bad of ['', '2', '2.3.4', 'a.b', '1234.5', '-1.2', '2.3 ']) {
			expect(await doneOf(encodeURIComponent(bad)), bad).toBeNull();
		}
	});

	it('counts a match that is selected twice once', async () => {
		const [a] = importedMatches(2);
		const result = await bulk([
			['ids', a],
			['ids', a],
			['ids', a],
			['discipline', 'outdoor']
		]);
		expect(result).toMatchObject({
			kind: 'redirect',
			location: '/wedstrijden/bulkbewerken?klaar=1.1'
		});
		expect(env.count('match', "WHERE discipline = 'outdoor'")).toBe(1);
	});

	it('lists the matches of the filter, and drops filter values that do not fit', async () => {
		importedMatches(3);
		const value = valueOf(await bulkPage('?scope=weird&season=not-a-season&source=excel&empty=1'));
		expect(value.filter).toEqual({ season: '', scope: '', source: 'excel', empty: true });
		expect((value.list as { total: number }).total).toBe(3);
		expect(value.maxIds).toBe(200);
		expect(value.seasons).toHaveLength(1);
	});

	it('clamps a page that does not exist, and keeps the filter for the form to post back to', async () => {
		importedMatches(3);
		const value = valueOf(await bulkPage('?source=excel&empty=1&page=999'));
		const list = value.list as { page: number; items: unknown[] };
		expect(list.page).toBe(1);
		expect(list.items).toHaveLength(3);
		// The form posts back to the list the owner was looking at (page 1 is the default).
		expect(value.query).toBe('source=excel&empty=1');
	});
});
