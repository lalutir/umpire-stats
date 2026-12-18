export const DEFAULT_DATABASE_PATH = './data/app.db';

/**
 * Location of the SQLite file. In production this is the Docker volume (/data/app.db).
 * Opens nothing: the connection is created by the database step.
 *
 * Reads the shell environment only. Vite dev does not load .env into process.env, so set
 * DATABASE_PATH in the shell if you need another path; the default matches .env.example.
 */
export function databasePath(env: Record<string, string | undefined> = process.env): string {
	const value = env.DATABASE_PATH?.trim();
	return value ? value : DEFAULT_DATABASE_PATH;
}
