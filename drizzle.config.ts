import { defineConfig } from 'drizzle-kit';
import { databasePath } from './src/lib/server/db/path';

// drizzle-kit reads DATABASE_PATH from the shell environment (it does not load .env).
// Default: ./data/app.db, same as .env.example.
export default defineConfig({
	dialect: 'sqlite',
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dbCredentials: { url: databasePath() }
});
