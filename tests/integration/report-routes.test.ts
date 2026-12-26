// The tournament report pages, called the way SvelteKit calls them. Names are fictional.

import { isRedirect } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	actions as uploadActions,
	load as uploadLoad
} from '../../src/routes/(app)/import/report/+page.server';
import {
	actions as runActions,
	load as runLoad
} from '../../src/routes/(app)/import/report/[runId]/+page.server';
import RunPage from '../../src/routes/(app)/import/report/[runId]/+page.svelte';
import { nl } from '../../src/lib/i18n/nl';
import { createAuthContext, setAuthContext } from '../../src/lib/server/auth/context';
import { ACTION } from '../../src/lib/urls';
import { seedUser, testConfig } from '../helpers/auth';
import { fakeEvent } from '../helpers/event';
import { createReportEnv } from '../helpers/report-env';
import { buildReportPdf } from '../helpers/report-pdf';

let env: ReturnType<typeof createReportEnv>;
let owner: App.Locals;
beforeEach(async () => {
	env = createReportEnv();
	vi.stubEnv('DATABASE_PATH', `${env.ctx.attachmentsDir}/app.db`);
	const auth = createAuthContext({ db: env.t.db, config: testConfig(), now: env.ctx.now });
	setAuthContext(auth);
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
	env.close();
});

const ANONYMOUS: App.Locals = { level: 'anonymous', user: null, session: null };

interface Result {
	redirect?: string;
	status?: number;
	data?: Record<string, unknown>;
}

async function call(
	handler: unknown,
	options: {
		path: string;
		locals?: App.Locals;
		params?: Record<string, string>;
		fields?: Array<[string, string | File]>;
	}
): Promise<Result> {
	const { event } = fakeEvent({
		method: options.fields ? 'POST' : 'GET',
		path: options.path,
		locals: options.locals ?? owner
	});
	const body = new FormData();
	for (const [name, value] of options.fields ?? []) body.append(name, value);
	const request = options.fields ? new Request(event.url, { method: 'POST', body }) : event.request;
	try {
		const result = await (handler as (event: never) => unknown)({
			...event,
			request,
			params: options.params ?? {}
		} as never);
		const failure = result as { status?: number; data?: Record<string, unknown> } | undefined;
		return failure?.status ? failure : { data: result as Record<string, unknown> };
	} catch (cause) {
		if (isRedirect(cause)) return { redirect: cause.location, status: cause.status };
		throw cause;
	}
}

const upload = (bytes: Buffer = buildReportPdf(), locals?: App.Locals) =>
	call(uploadActions[ACTION.upload], {
		path: '/import/report',
		locals,
		fields: [['file', new File([new Uint8Array(bytes)], 'report.pdf')]]
	});

const open = async (runId: string) => {
	const result = await call(runLoad, { path: `/import/report/${runId}`, params: { runId } });
	const data = result.data as never;
	return { data: result.data!, html: render(RunPage, { props: { data, form: null } }).body };
};

describe('the upload page', () => {
	it('refuses a file that is not a report, and writes nothing', async () => {
		const result = await upload(Buffer.from('hello'));
		expect(result.status).toBe(400);
		expect(result.data?.message).toBe(nl.importReport.errors.not_a_pdf);
		expect(env.count('import_run')).toBe(0);
	});

	it('refuses someone who is not logged in', async () => {
		expect((await upload(undefined, ANONYMOUS)).status).toBe(403);
		await expect(
			call(uploadLoad, { path: '/import/report', locals: ANONYMOUS })
		).resolves.toMatchObject({ redirect: '/inloggen' });
		expect(env.count('import_run')).toBe(0);
	});
});

describe('the run page', () => {
	it('shows the preview, confirms it and undoes it', async () => {
		const uploaded = await upload();
		expect(uploaded.redirect).toMatch(/^\/importeren\/toernooirapport\/[0-9a-f-]{36}$/);
		const runId = uploaded.redirect!.split('/').at(-1)!;

		const preview = await open(runId);
		expect(preview.html).toContain('Germany – France');
		expect(preview.html).toContain('Wordt ingevuld: datum 19-07-2019, starttijd 10:20');
		expect(preview.html).toContain('In het rapport staat 65. Dat cijfer wordt niet overgenomen.');
		expect(preview.html).toContain('voor Test Masters Cup (2018-2019): 8,20.');
		expect(env.count('match', 'WHERE match_date IS NOT NULL')).toBe(0);

		const confirmed = await call(runActions[ACTION.confirm], {
			path: `/import/report/${runId}`,
			params: { runId },
			fields: []
		});
		expect(confirmed.redirect).toBe(`/importeren/toernooirapport/${runId}`);
		expect(env.count('match', 'WHERE match_date IS NOT NULL')).toBe(5);
		expect((await open(runId)).html).toContain(nl.importReport.run.appliedIntro);

		const undone = await call(runActions[ACTION.undo], {
			path: `/import/report/${runId}`,
			params: { runId },
			fields: []
		});
		expect(undone.data).toEqual({ undone: true });
		expect(env.count('match', 'WHERE match_date IS NOT NULL')).toBe(0);
	});

	it('keeps the choices of a refreshed preview in the address', async () => {
		const runId = (await upload()).redirect!.split('/').at(-1)!;
		const preview = await open(runId);
		const [first] = preview.data.rows as Array<{ ref: string }>;
		const refreshed = await call(runActions[ACTION.refresh], {
			path: `/import/report/${runId}`,
			params: { runId },
			fields: [[`link.${first.ref}`, 'none']]
		});
		expect(refreshed.redirect).toBe(
			`/importeren/toernooirapport/${runId}?koppeling.${first.ref}=geen`
		);
	});

	it('is not there for a run of another importer', async () => {
		await expect(
			call(runLoad, {
				path: '/import/report/01900000-0000-7000-8000-000000000000',
				params: { runId: '01900000-0000-7000-8000-000000000000' }
			})
		).rejects.toMatchObject({ status: 404 });
	});
});
