import {
	test as base,
	expect,
	type Browser,
	type BrowserContext,
	type Page
} from '@playwright/test';
import { loadConfig } from '../../src/lib/server/auth/config';
import { totpCode } from '../../src/lib/server/auth/totp';
import { openDatabase } from '../../src/lib/server/db/client';
import { CHEAP_ARGON2, seedUser, type SeededUser } from '../helpers/seed-user';
import { E2E_APP_SECRET } from './constants';

/**
 * Seeds an owner account through a second connection to the server's database (WAL), the way the
 * user:create command does, with TOTP already enrolled unless `totp: false`. One user per test.
 */
export async function createOwner(options: { totp?: boolean } = {}): Promise<SeededUser> {
	const databasePath = process.env.DATABASE_PATH;
	if (!databasePath) throw new Error('DATABASE_PATH is not set (playwright.config.ts sets it)');
	const db = openDatabase(databasePath);
	try {
		const config = loadConfig(
			{ APP_SECRET: E2E_APP_SECRET },
			{ production: false, argon2: CHEAP_ARGON2 }
		);
		return await seedUser({ db, config, now: () => new Date() }, { totp: options.totp ?? true });
	} finally {
		db.$client.close();
	}
}

/** The code an authenticator shows now (or `steps` 30-second steps later). */
export function codeNow(secret: string, steps = 0): string {
	return totpCode(secret, Date.now() + steps * 30_000);
}

let counter = 0;

export const test = base.extend({
	// A different client address per test (the server reads the last X-Forwarded-For value), so one
	// test's failed logins never count against another's IP limit.
	// Playwright reads the fixtures a function needs from its first argument, so it must be a pattern.
	// eslint-disable-next-line no-empty-pattern
	extraHTTPHeaders: async ({}, use, testInfo) => {
		counter += 1;
		await use({
			'x-forwarded-for': `10.${testInfo.workerIndex % 250}.${counter >> 8}.${counter & 255}`
		});
	},
	// The app links to its Dutch addresses only: a 308 means a link, form or redirect still uses an
	// English one (ADR 0013).
	page: async ({ page }, use) => {
		const redirected: string[] = [];
		page.on('response', (response) => {
			if (response.status() === 308) redirected.push(response.url());
		});
		await use(page);
		expect(redirected).toEqual([]);
	}
});
export { expect };

/** Fills in the password step. Stops at the second-factor page or the setup page. */
export async function submitPassword(
	page: Page,
	owner: Pick<SeededUser, 'email' | 'password'>,
	options: { stayOnPage?: boolean } = {}
) {
	if (!options.stayOnPage) await page.goto('/inloggen');
	await page.getByLabel('E-mailadres').fill(owner.email);
	await page.getByLabel('Wachtwoord').fill(owner.password);
	await page.getByRole('button', { name: 'Inloggen' }).click();
}

/** Both steps, with a TOTP code for the seeded secret. Ends on the home page. */
export async function logIn(
	page: Page,
	owner: SeededUser,
	options: { code?: string; landOn?: string | RegExp; stayOnPage?: boolean } = {}
) {
	await submitPassword(page, owner, { stayOnPage: options.stayOnPage });
	await expect(page.getByRole('heading', { level: 1, name: 'Tweede stap' })).toBeVisible();
	await page.getByLabel('Code', { exact: true }).fill(options.code ?? codeNow(owner.secret!));
	await page.getByRole('button', { name: 'Bevestigen' }).click();
	await expect(page).toHaveURL(options.landOn ?? '/');
}

/** Both steps with a recovery code instead of a TOTP code. */
export async function logInWithRecoveryCode(
	page: Page,
	owner: SeededUser,
	index: number,
	options: { landOn?: string | RegExp; stayOnPage?: boolean } = {}
) {
	await submitPassword(page, owner, { stayOnPage: options.stayOnPage });
	await expect(page.getByRole('heading', { level: 1, name: 'Tweede stap' })).toBeVisible();
	await page.getByLabel('Code', { exact: true }).fill(owner.recoveryCodes![index]);
	await page.getByRole('button', { name: 'Bevestigen' }).click();
	await expect(page).toHaveURL(options.landOn ?? '/');
}

let deviceCounter = 0;

/** A second browser profile (another device) with its own client address and cookies. */
export async function newDevice(
	browser: Browser,
	baseURL: string
): Promise<{ context: BrowserContext; page: Page }> {
	deviceCounter += 1;
	const context = await browser.newContext({
		baseURL,
		viewport: { width: 390, height: 844 },
		extraHTTPHeaders: { 'x-forwarded-for': `10.250.${deviceCounter >> 8}.${deviceCounter & 255}` }
	});
	return { context, page: await context.newPage() };
}

/** Console messages that report a Content-Security-Policy violation (and uncaught page errors). */
export function watchForCspViolations(page: Page): string[] {
	const problems: string[] = [];
	page.on('console', (message) => {
		const text = message.text();
		if (/content security policy|refused to (apply|load|execute|connect|frame)/i.test(text)) {
			problems.push(text);
		}
	});
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	return problems;
}
