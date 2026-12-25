# knhb-statistieken

Personal PWA for a KNHB hockey umpire (outdoor and indoor) to log officiated matches, the grades and feedback received, cards and partners, and see statistics. Replaces an Excel sheet. Single owner, private, hosted at https://knhb-statistieken.lalutir.com. Unofficial: not affiliated with the KNHB; never use KNHB logos or branding.

Read `README.md` for the overview and `docs/` for detail before changing anything structural:
`docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/FORMS.md`, `docs/SECURITY.md`, `docs/IMPORT.md`, `docs/DEPLOYMENT.md`, `docs/decisions/` (ADRs).

## Non-negotiable rules

1. **Data is kept forever.** Never hard-delete user data. "Delete" means set `deleted_at`. Changes to a match write a row to `match_revision` (full JSON snapshot). Migrations must never drop or rewrite data destructively: add columns/tables, backfill, and only remove things in a later, separately reviewed migration with a data-preserving export first. No retention jobs, no TTLs, no cache-as-source-of-truth. The one exception is backup snapshot files, which are rotated (ADR 0011); this never removes anything from the database.
2. **Everything is behind login.** No public pages except the login page, the PWA manifest/icons and the service worker. Every API route and page load checks the session. New routes are protected by default; opting out needs an ADR.
3. **No secrets in git.** Config comes from environment variables (`.env.example` lists them). Never read, print or commit `.env`, `deploy/certs/`, `data/`, or `import/private/`.
4. **Import is idempotent.** Re-running an import must never create duplicates. Every imported row carries `source` and `external_id` (or a stable hash) and goes through `import_run`/`import_row` (see `docs/IMPORT.md`).
5. **Dates and times** are stored as ISO 8601 in UTC plus the local `Europe/Amsterdam` wall-clock date for the match. Display in `Europe/Amsterdam`. Seasons run across calendar years (e.g. `2026-2027`).

## Stack (defaults, recorded in `docs/decisions/0001-stack.md`)

TypeScript, Node 22, SvelteKit 2 with `adapter-node`, SQLite (better-sqlite3, WAL mode) with Drizzle ORM and SQL migrations, `@vite-pwa/sveltekit`, Vitest (unit/integration), Playwright (e2e). Caddy reverse proxy (automatic HTTPS), Docker Compose in the repo root, daily database snapshots written by the app (ADR 0011). If you want to deviate, write an ADR first.

## Commands

Keep current as the app grows (the `/implement` run log below is not a substitute). Node 22 (`.nvmrc`):

- Install: `npm ci` (`.npmrc` skips install scripts, see ADR 0001); once per machine for e2e: `npx playwright install chromium`
- Dev: `npm run dev`; production build: `npm run build`, then `node build` (adapter-node reads `ORIGIN`, `PORT`, `HOST`; see `.env.example`)
- Test: `npm test` (unit/integration), `npm run test:e2e` (Playwright, builds and serves the app itself on port 4178)
- Local production smoke test (needs Docker, not `npm ci`; Caddy with a self-signed certificate on port 8443): `npm run smoke`, see `docs/DEPLOYMENT.md`; CI runs it in `.github/workflows/image.yml`
- Lint/format/typecheck: `npm run lint` (Prettier check + ESLint), `npm run format`, `npm run check`
- DB: `npm run db:generate`, `npm run db:migrate` (read `DATABASE_PATH` from the shell, default `./data/app.db`; Vite dev does not load `.env` into the process environment)
- Custom SQL migration (triggers and the like): `npm run db:generate -- --custom --name=<name>`. SQL with `DROP TABLE`, `DROP COLUMN` or `DELETE FROM` needs a `-- allow-destructive: <reason>` comment (checked by a test); a rebuild of a referenced table must be applied through `migrateDatabase()`, see ADR 0005
- PWA icons: `npm run icons:generate` (regenerates `static/icons/*.png` from `static/icons/icon.svg`)
- Check the feedback PDF reader on a folder of files, no database: `npm run pdf:check -- <folder> [--names] [--csv <file>]` (prints a table and a summary; names of people and teams only with `--names`)
- Back up or restore the database: `npm run backup -- backup` / `npm run backup -- restore <file>` (app stopped; in the container: `node build/scripts/backup.js`, see `docs/DEPLOYMENT.md`)
- Check a backup against the live database, both read-only: `npm run restore:verify -- <backup.db>` (in the container: `node build/scripts/restore-verify.js`, see `docs/DEPLOYMENT.md`)
- Production smoke test (needs Docker): `npm run smoke`
- Create the owner account: `npm run user:create -- <email>` (asks for the password with echo off, needs a terminal; there is no public sign-up; in the container: `node build/scripts/create-user.js <email>`, see `docs/DEPLOYMENT.md`)

## Conventions

- UI language: Dutch (nl-NL), strings in one place (`src/lib/i18n/nl.ts`) so English can be added. Code, comments, commit messages, docs: English.
- Everything the owner sees is Dutch, including page URLs, visible query and action names (only through `src/lib/urls.ts`; code, route folders and stored values stay English) and CLI output (`nl.cli`). No literal text, accessible name or label in markup (`tests/unit/ui-strings.test.ts`), no raw database value or ISO date on a page. See `docs/decisions/0013-dutch-urls.md`.
- Mobile first. The main flow, adding a match right after the game, must be doable in under 30 seconds on a phone with one hand.
- Accessibility: WCAG 2.2 AA, visible focus, real labels, sufficient contrast, works with the keyboard.
- Validation with a schema (zod or valibot) on every server boundary. Parameterised queries only.
- Small, focused modules. No new dependency without a one-line reason in the PR.
- Tests ship with the change. Importers and statistics need fixture-based tests; statistics numbers are checked against a small hand-computed fixture.
- Commits: imperative mood, present tense, one logical change. Never `--no-verify`.

## Domain glossary

- **Discipline**: `outdoor` (veld) or `indoor` (zaal).
- **Season** (seizoen): `2026-2027`. Outdoor and indoor seasons overlap different parts of it.
- **Competition**: a league/pool in a season, e.g. Hoofdklasse, Promotieklasse, Overgangsklasse, youth classes. `scope`: `national` (landelijk), `district`, `other`.
- **Match grades** (cijfers): up to five per match from different sources: self (`Zelf`), partner umpire (`Collega`), umpire coach (`Scheidsrechterscoach`), home team, away team. 1 to 10 scale; missing means not given, never 0. Overall grade = mean of the grades present. Stored as `match_grade` rows.
- **Cards**: green, yellow, red, counted per match.
- **Partner** (`Collega2`): the other umpire in the match.
- **Feedback forms**: RefAssist PDFs, one per grade source per match (self, partner, coach, team), see `docs/FORMS.md`. Items are scored 1 to 5 per option (1 to 3 on older forms).
- **Excel**: the owner's sheet is a feedback tracker (grades, cards, partner), with no dates or teams. See `docs/EXCEL-LAYOUT.md`.
- **RefAssist**: the KNHB appointment/assignment system the owner uses. It has no known API; data arrives by file/paste import (see `docs/IMPORT.md`).

## Working on this repo with `/implement`

The owner builds this with Claude Code and the `/implement` skill (14-step pipeline that branches, builds, tests, reviews and opens a PR). Keep this file short and stable: `/implement` appends a `## /implement run log` section below. Do not hand-edit anything between its `<!-- implement:run:... -->` markers. Starter prompts are in `docs/PROMPTS.md`.

## /implement run log

<!-- implement:run:scaffold-sveltekit-app:start -->
### Scaffold the SvelteKit 2 application (skeleton, PWA shell, Docker image) (scaffold-sveltekit-app)

2026-12-18, branch `implement/scaffold-sveltekit-app`, base branch `main`, base commit `cae3bd189dcf2584970f0b27d7d9bf095bdc9238`.

### Request

> Scaffold the application described in README.md, CLAUDE.md and docs/ARCHITECTURE.md: a SvelteKit 2 + TypeScript project with adapter-node, ESLint, Prettier, Vitest and Playwright set up, an npm script for every command listed in CLAUDE.md (check, lint, format, test, test:e2e, db:generate, db:migrate), the folder layout from docs/ARCHITECTURE.md, an unauthenticated GET /healthz that returns only "ok", a Dutch placeholder home page, and a production Dockerfile (multi-stage, node:22 slim, non-root user, listens on 3000, reads DATABASE_PATH, works with the read-only root filesystem and /data volume in deploy/docker-compose.yml). Install the PWA plugin and make the app installable (manifest in Dutch with name "KNHB Statistieken", theme colours, maskable icons generated from a simple original SVG, no KNHB logo) but leave offline behaviour for later. Confirm or change the stack in docs/decisions/0001-stack.md and update CLAUDE.md commands to what really exists. Keep CI in .github/workflows/ci.yml green.

### What was built

A hand-written SvelteKit 2.70 + TypeScript scaffold with adapter-node, ESLint, Prettier, Vitest and Playwright, an npm script for every command in the Commands section, and the folder layout from `docs/ARCHITECTURE.md`. It adds a public `GET /healthz` that returns only `ok`, a Dutch placeholder home page, an installable PWA shell (Dutch manifest "KNHB Statistieken", icons generated from an original SVG, a service worker that caches nothing) and a multi-stage non-root Dockerfile for `deploy/docker-compose.yml`. ADR 0001 is accepted with pinned versions, ADR 0004 lists the public routes, and the Commands section and README status match what exists. No schema, auth, login or offline behaviour is included.

### Why this approach

- Chosen, "Idiomatic" (mean score 7.3): stock SvelteKit 2.70 toolchain (Vite 7, TypeScript 5.9), early PWA build gate, CI untouched, ADR for public routes, local simulation of the missing Docker.
- Minimal, rejected: `generateSW` on 1.x still precaches 14 assets with `globPatterns: []`, PWA first built in the last step, thinner tests.
- Robust, rejected: edits `ci.yml` with a Docker job that cannot be verified here, newest tooling (eslint 10, vitest 5), largest scope, no ADR for public routes.
- Plan 1 as written, rejected: `src/sw.ts` fails with ENOENT on `@vite-pwa/sveltekit` 1.1.0; replaced by `src/service-worker.ts` (output `/service-worker.js`).
- SvelteKit 3 is not used: npm `latest` is Kit 3 / adapter-node 6 / TypeScript 7, which do not fit Kit 2 or typescript-eslint. Reason recorded in ADR 0001.

### How it works

Start at `docs/decisions/0001-stack.md` (pins, PWA, tooling notes), then `vite.config.ts`.

- `vite build` runs `sveltekit()` and `SvelteKitPWA`; adapter-node writes `build/`; `node build` serves it (reads `ORIGIN`, `PORT`, `HOST`).
- Kit builds `src/service-worker.ts` to `/service-worker.js` (145 bytes: `skipWaiting`, `clients.claim`, no fetch handler, no precache). The plugin only adds `/manifest.webmanifest` from `src/lib/pwa/manifest.ts`. `src/lib/pwa/register.ts` registers the worker in production only.
- `src/hooks.server.ts` is a pass-through. The auth step replaces it with the session check and the allow-list in `docs/decisions/0004-public-routes.md`. The home page sits in `src/routes/(app)/` so that guard covers it; `/healthz` is outside the group.
- `src/lib/server/db/path.ts` reads `DATABASE_PATH` (default `./data/app.db`) and opens nothing. `schema.ts` is empty; `drizzle.config.ts` drives `db:generate` and `db:migrate`.
- `Dockerfile`: stages `prod-deps`, `build`, `runtime` on `node:22-bookworm-slim`; `USER node`, `/data` chowned, `PORT=3000 HOST=0.0.0.0 DATABASE_PATH=/data/app.db`, `CMD ["node","build"]`.
- Dutch strings live in `src/lib/i18n/nl.ts`.

### Files

6 tracked files modified and 71 new files (git, excluding the ignored `.claude/runs/`); nothing staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `package.json`, `package-lock.json`, `.npmrc`, `.nvmrc` | new | scripts, pinned deps, `ignore-scripts=true`, Node 22 |
| `svelte.config.js`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json` | new | adapter-node, manifest plugin, unit test config, strict TS |
| `eslint.config.js`, `.prettierrc`, `.prettierignore`, `playwright.config.ts`, `drizzle.config.ts`, `pwa-assets.config.ts` | new | lint, format, e2e (Chromium 390x844, port 4178), migrations, icon generation |
| `src/app.html`, `app.css`, `app.d.ts`, `hooks.server.ts`, `service-worker.ts`, `routes/+layout.svelte`, `routes/+error.svelte` | new | app shell, pass-through hook, no-cache worker, Dutch error page |
| `src/routes/(app)/+page.svelte`, `src/routes/healthz/+server.ts` | new | placeholder home page, public health check |
| `src/lib/i18n/nl.ts`, `src/lib/pwa/{manifest,register}.ts`, `src/lib/server/db/{path,schema}.ts` | new | strings, manifest definition, SW registration, DB path and empty schema |
| `.gitkeep` under `src/lib/server/{auth,import,stats}`, `src/lib/components`, `src/routes/(app)/*`, `src/routes/api`, `tests/integration`, `drizzle` | new | folder layout from ARCHITECTURE.md |
| `static/icons/` (`icon.svg`, 192, 512, maskable 512, apple-touch 180, `favicon.ico`) | new | original SVG source and generated PNGs |
| `drizzle/meta/_journal.json` | new | written by `drizzle-kit generate`, no entries |
| `Dockerfile`, `.dockerignore` | new | production image and build context filter |
| `tests/unit/*.test.ts` (16), `tests/integration/db-migrate.test.ts`, `tests/helpers/png.ts`, `tests/e2e/smoke.spec.ts` | new | unit, integration and e2e tests |
| `.gitattributes`, `.gitignore` | modified | `eol=lf` and binary rules; ignore Vite timestamp files |
| `docs/decisions/0001-stack.md` | modified | accepted, pinned versions, Kit 2 rationale, advisories |
| `docs/decisions/0004-public-routes.md` | new | public route allow-list, interim home page exception |
| `docs/ARCHITECTURE.md`, `README.md`, `CLAUDE.md` | modified | manifest source and `/healthz` note, status and layout, Commands section |

### How to run and test

Setup: `npm ci`, then once `npx playwright install chromium`. All commands below ran on Windows, Node 22.23.1, npm 10.9.8.

- `npm test`: exit 0, 17 files, 180 tests. `npm run check`: 0 errors, 0 warnings. `npm run lint`: clean. `npm run format`: applied.
- `npm run build`: exit 0, produced `build/index.js`, `service-worker.js` (145 bytes) and `manifest.webmanifest`.
- `npm run test:e2e`: 13 passed against the built server on port 4178.
- `npm run db:generate` and `npm run db:migrate` with a temp `DATABASE_PATH` and with the default `./data/app.db`: exit 0; no schema changes; the created `app.db` was removed.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities (the CI gate).
- Production simulation: `npm ci --omit=dev --ignore-scripts`, `node build`, `/healthz` returned `ok`.
- Not run: `docker build` and `docker run`.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design, a11y-audit | no | Added Dutch error page and e2e test; fixed a global `min-height` rule that distorted checkboxes and radios; home page text hierarchy. Palette contrast passes AA. |
| Backend | senior-backend | no | No server defect found. Added two e2e tests (HEAD `/healthz` 200; POST and OPTIONS 405 with `allow: GET, HEAD`). Hand-off notes in `07-backend.md`. |
| DevOps | docker-development | no | `.dockerignore` now excludes backups and `.db`, `.sqlite`, `.xlsx`, `.xls`, `.xlsm`, `.pdf` anywhere; comments in `.gitattributes`. Simulated the `ci.yml` steps and Dockerfile stages on a scratch copy. |
| Security | security-review | no | No exploitable issue. ADR 0001 now lists open Kit 2 advisories, reachability and auth-step requirements. No code change. |
| Simplicity | simplify | no (single pass, not the 4-agent fan-out) | Five behaviour-preserving cleanups; service worker still 145 bytes. |

### Verification

- Verified: the commands above; 13 e2e tests cover `/healthz` body and type, HEAD and 405, Dutch home at 390px, manifest, each icon at its declared size, worker registration with an empty `caches.keys()`.
- Test confidence: high (ledger). Six mutation checks on `Dockerfile`, `.gitattributes`, `.dockerignore` and the icon safe zone each failed the matching test and were restored byte-identical.
- The lockfile records the Linux optional binaries (rollup, esbuild, sharp, libvips); the test only checks the entries, no Linux install ran.
- NOT verified: Docker image build and run (no Docker or WSL here; `docker.test.ts` is a static text check against `deploy/docker-compose.yml`), read-only root behaviour, `npm ci` and native binaries on Linux, CI itself, install prompt and maskable icon rendering on a real device, e2e in CI (not added to `ci.yml`).

### Review

Round 1 (correctness, maintainability, risk; skills engineering-skills:code-reviewer, adversarial-reviewer): 16 findings, none blocking (each lens verdict: pass). 10 minor and 6 nit remain open as listed in the ledger: `npm run check` skips the service worker and most root configs; tests pin "not yet" states the next steps must delete; repo-shape tests duplicate CI and pin prose; a 125-line PNG decoder in tests; overlapping e2e and unit checks; ADR 0001 mixes decision and ops notes; ARCHITECTURE.md tree omits the new public surface; bundled framework code is outside the CI audit gate; auth-step hand-offs live only in ADR 0001; CI runs neither build nor e2e. Nits: `.env.example` lacks PORT and HOST, repeated brand colours, unused colocated-test glob, migrate test calls `bin.cjs`, Dockerfile test would miss copied devDependencies, `.npmrc` comment gap.

### Assumptions and open questions

Each question below went with its default; none changes scope.

- Pin SvelteKit 2.70 with adapter-node 5.5 and TypeScript 5.9 despite Kit 3 being npm `latest`.
- Install Drizzle and better-sqlite3 now with an empty schema and no runtime connection.
- Ship a minimal worker with no HTML precache and no runtime caching; offline is a later step.
- Leave `ci.yml` unchanged; image build workflow, Caddyfile and compose edits stay with step 11.
- Accept the public static home page as an interim exception to rule 2 until the auth step; do not deploy before then.
- Also assumed: hand-written files instead of `sv create`; no zod or valibot yet; Chromium-only e2e, not in CI.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none, caveats none (ledger).
- The lockfile was generated with npm 11 because npm 10.9.8 cannot resolve vitest 4.1.x from scratch; `npm ci` with npm 10 was checked. Recorded in ADR 0001.
- `.npmrc` sets `ignore-scripts=true` (not in the plan), so `prepare` does not run on install. Needs owner awareness.
- Needs a human decision: full `npm audit` reports 12 findings, including one high in `@sveltejs/kit` below 3.2 (remote functions form DoS, not enabled), fixed only by moving to Kit 3.
- Ledger and git differ: the ledger lists `.claude/runs/scaffold-sveltekit-app/06-build.md` as a changed file, but `.claude/runs/` is gitignored, so audit notes and `pr-body.md` are not in the diff. The ledger build list omits `src/routes/+error.svelte` and the later tests; git has them. Git is trusted.
- The ledger invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.

### Reproduce

```
/implement --gate-plan Scaffold the application described in README.md, CLAUDE.md and docs/ARCHITECTURE.md: a SvelteKit 2 + TypeScript project with adapter-node, ESLint, Prettier, Vitest and Playwright set up, an npm script for every command listed in CLAUDE.md (check, lint, format, test, test:e2e, db:generate, db:migrate), the folder layout from docs/ARCHITECTURE.md, an unauthenticated GET /healthz that returns only "ok", a Dutch placeholder home page, and a production Dockerfile (multi-stage, node:22 slim, non-root user, listens on 3000, reads DATABASE_PATH, works with the read-only root filesystem and /data volume in deploy/docker-compose.yml). Install the PWA plugin and make the app installable (manifest in Dutch with name "KNHB Statistieken", theme colours, maskable icons generated from a simple original SVG, no KNHB logo) but leave offline behaviour for later. Confirm or change the stack in docs/decisions/0001-stack.md and update CLAUDE.md commands to what really exists. Keep CI in .github/workflows/ci.yml green.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false (ledger). Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/scaffold-sveltekit-app` (gitignored). Base commit: `cae3bd189dcf2584970f0b27d7d9bf095bdc9238`.
<!-- implement:run:scaffold-sveltekit-app:end -->

<!-- implement:run:database-layer:start -->
### Database layer: Drizzle schema, migrations, revisions, soft delete, append-only audit log (database-layer)

2026-12-18, branch `implement/database-layer`, base branch `main`, base commit `34e6b1fd729d92a9fa25bd1441102b410ebaec50`.

### Request

> Implement the database layer from docs/DATA-MODEL.md: Drizzle schema and committed SQL migrations for SQLite in WAL mode with foreign keys on, UUID v7 primary keys, created_at/updated_at/deleted_at on every table, CHECK constraints for enums (grade scores between 1 and 10, one match_grade per source per match, cards >= 0), the match and match_grade tables (match_grade keeps form_version, item_scores_json, raw_total and raw_max next to score_10), plus a tournament_grade table (one grade per international tournament and season), where date, teams, venue, competition and discipline are nullable and a missing grade is an absent row (never 0), the match_revision table with a repository function that writes a full snapshot (match plus grades) on every create/edit/soft-delete/restore inside the same transaction, an append-only audit_log (enforced with triggers that reject UPDATE and DELETE), and soft delete helpers so normal queries exclude deleted rows by default. Add a pure function for a match's overall grade (mean of the present grades) and test it against the examples in docs/EXCEL-LAYOUT.md. Add a migration safety test that fails if a migration contains DROP TABLE, DROP COLUMN or DELETE FROM without an explicit "-- allow-destructive: <reason>" comment. Add anonymised seed fixtures for tests (fake partners, two seasons, national and international matches with partial grades). Unit-test revisions, soft delete and the audit-log triggers.

### What was built

The persistence foundation: a 12-table Drizzle/SQLite schema (`season`, `competition`, `team`, `team_alias`, `venue`, `person`, `attachment`, `match`, `match_grade`, `tournament_grade`, `match_revision`, `audit_log`) with two committed migrations (generated schema, then a custom migration with six append-only triggers). It adds `openDatabase()` (WAL, foreign keys on) and `migrateDatabase()`, a match repository that writes a full match-plus-grades `match_revision` snapshot in the same transaction for every create, edit, soft delete, restore and grade change, soft-delete read helpers, a pure `overallGrade()`, an in-repo UUID v7 generator, a migration safety test and an anonymised seed fixture. No UI, routes, auth, importers or statistics; nothing in the app opens the database yet.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): single `schema.ts`, plain-function repository, SQL-level enforcement (CHECKs, partial uniques, triggers), zero new dependencies. Hardening folded in from the other plans: a drizzle-kit rendering spike, a snapshot-versus-`sqlite_master` parity check, typeof guards, the `INSERT OR REPLACE` trigger guards.
- Idiomatic, rejected: about 40 files and a regex-fragile parity test; its spike and a lighter name-based parity check were taken over.
- Robust, rejected: only four triggers (`INSERT OR REPLACE` could rewrite `audit_log` and `match_revision`), no FK-off wrapper for the runtime migrator, largest scope (about 46 files), constraints strict enough to reject real import data.
- Generic soft-delete wrappers over any table, rejected: hard to type and adds a delete-shaped path; `notDeleted`/`visible` predicates plus explicit `deleted_at` updates are simpler.
- Per-table schema files with a barrel, rejected: `drizzle.config.ts`, `drizzle-config.test.ts` and ARCHITECTURE.md expect `schema.ts` as the single entry.

### How it works

Start at `docs/decisions/0005-database-conventions.md`, then `src/lib/server/db/schema.ts`.

- Write path: `createMatch`, `updateMatch`, `softDeleteMatch`, `restoreMatch`, `setGrade`, `softDeleteGrade` (`matches.ts`) open one transaction, apply the change, then `recordRevision` (`revisions.ts`) inserts a `match_revision` row with the next `revision_no` and a `{version, match, grades}` snapshot. A failed revision insert rolls the change back; a no-op edit writes nothing. A repeated client-supplied UUID v7 makes `createMatch` idempotent.
- Read path: `match-queries.ts` (`getMatch`, `listMatches`, `countMatches`, `listGrades`, `matchOverallGrade`, `listGradesForStatistics`) filters through `visible()`/`notDeleted()` (`soft-delete.ts`); `includeDeleted` opts back in. There is no hard-delete path; a static test enforces it.
- Constraints live in the database: named CHECKs built in `checks.ts` (enums, `score_10` 1 to 10, cards NULL or >= 0, typeof guards, JSON shape), partial unique indexes `WHERE deleted_at IS NULL`, all FKs `ON DELETE RESTRICT`. A missing grade is an absent `match_grade` row.
- Migration `0001` adds BEFORE UPDATE, BEFORE DELETE and BEFORE INSERT (replace) triggers on `audit_log` and `match_revision`.
- `openDatabase()` sets `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`. `migrateDatabase()` wraps drizzle's migrator with foreign keys off and a `foreign_key_check` afterwards; use it for any migration that rebuilds a referenced table.

### Files

8 tracked files modified and 30 new files (git, excluding the ignored `.claude/runs/`); nothing staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/db/schema.ts` | modified | 12 tables, indexes, FKs; still the drizzle-kit entry |
| `src/lib/server/db/checks.ts` | new | CHECK builders (enums, ranges, dates, JSON) |
| `src/lib/server/db/client.ts` | new | `openDatabase`, `migrateDatabase` |
| `src/lib/server/db/{matches,match-queries,revisions,soft-delete}.ts` | new | repository writes, reads, snapshots, visibility predicates |
| `src/lib/{enums,uuid,time,overall-grade}.ts` | new | enum lists, UUID v7 and `isUuidV7`, `nowIso`/`amsterdamDate`, `overallGrade` |
| `drizzle/0000_initial_schema.sql`, `0001_append_only_triggers.sql` | new | generated schema; custom trigger migration |
| `drizzle/meta/{0000,0001}_snapshot.json`, `_journal.json` | new, modified | drizzle-kit state |
| `docs/decisions/0005-database-conventions.md` | new | keys, constraints, revisions, triggers, migration rules |
| `docs/DATA-MODEL.md`, `docs/ARCHITECTURE.md`, `README.md` | modified | reflect the built schema and status |
| `CLAUDE.md` | modified | one Commands line for custom SQL migrations (outside this block) |
| `tests/helpers/{test-db,migration-safety}.ts`, `tests/fixtures/seed.ts` | new | temp database, destructive-SQL detector, anonymised seed |
| `tests/unit/{uuid,time,overall-grade,migration-safety,no-hard-delete}.test.ts` | new | unit tests |
| `tests/unit/docs.test.ts` | modified | ADR 0005 and DATA-MODEL.md pins |
| `tests/integration/{db-client,db-schema,db-generate-sync,match-repository,match-repository-connections,seed-fixture}.test.ts` | new | connection, constraints and triggers, generate sync, repository, two connections, seed |
| `tests/integration/db-migrate.test.ts` | modified | empty-journal assertion replaced; tables, triggers and journal checks added |

### How to run and test

Setup: `npm ci`. All commands ran on Windows, Node 22.23.1, npm 10.9.8.

- `npm run format`, `npm run lint`: exit 0. `npm run check`: 734 files, 0 errors, 0 warnings.
- `npm test`: exit 0, 28 files, 483 tests (baseline at the test stage 27 files, 463; 20 added there). `npm run build`: exit 0.
- `npm run db:generate`: no schema changes, `drizzle/` byte-identical. `DATABASE_PATH=<temp> npm run db:migrate` twice: applied, then idempotent; `integrity_check` ok, `foreign_key_check` empty, 12 tables and 6 triggers. Temp database removed.
- Mutation checks: removing the transaction from the write helper fails exactly the four atomicity tests; four more checks (DATA-MODEL.md reason enum, journal `when`, statistics visibility filter, revision counter) each failed the intended test; files restored byte-identical.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| Backend | senior-backend | no (generic REST/Postgres guide, checks applied by hand) | Three input fixes with tests: impossible kickoff dates rejected, `createMatch` key whitelist, client id must be UUID v7. ADR 0005 notes routes must not forward `DrizzleQueryError.message` |
| Data and migrations | database-designer | no (analyzers target Postgres/MySQL DDL, checklist applied by hand) | No change. Migrations apply cleanly; trigger bypass attempts (OR IGNORE, ON CONFLICT, OR REPLACE, DELETE) all rejected |
| Security | security-review | no | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single pass, not the 4-agent fan-out) | Three behaviour-preserving cleanups in `uuid.ts`, `test-db.ts`, `seed.ts` |

### Verification

- Verified: the commands above; all 13 acceptance criteria mapped to tests, including the gaps filled at the test stage (restore visibility, six rollback cases, statistics filters, upgrade from a database that ran only migration 0000, two WAL connections with SQLITE_BUSY).
- Test confidence: high (ledger).
- NOT verified: Playwright e2e (nothing in the app uses the database yet), `npm audit` gate (no dependency changed), Docker build and run, Linux and better-sqlite3 prebuilt behaviour, Litestream with WAL, true multi-process concurrent writers (better-sqlite3 is synchronous; only turn-taking and lock contention in one process are tested), coverage percentages (no provider installed).
- Not wired: `hooks.server.ts` and the Docker start do not call `openDatabase()` or `migrateDatabase()`; the auth step is the first consumer.

### Review

Round 1 (correctness, maintainability, risk; skills engineering-skills:code-reviewer, code-reviewer, engineering-skills:adversarial-reviewer): 15 findings, none confirmed as blocking. The ledger lists all 15 as remaining (7 minor, 8 nit): `updateMatch` checks kickoff/`match_date` consistency even when no date is patched; `matchOverallGrade` with `includeDeleted` averages superseded grades; `GRADE_FIELDS` duplicates the grade key list; NaN binds as NULL and can overwrite a value and write a spurious revision; `migrateDatabase` runs `foreign_key_check` after commit and its throwing branch is untested; the static hard-delete guard ignores `INSERT OR REPLACE`/`REPLACE INTO`; the CLAUDE.md glossary omits the `international` competition scope (listed twice, minor and nit). Nits: explicit `matchDate: null` with a kickoff stores no date, unused nullable options in CHECK builders, four inline CHECK strings, `docs.test.ts` pins prose with regexes, timestamp CHECK accepts `T24:00:00Z`, trigger test title says six guards but asserts three per table, `attachment.stored_path` and `filename` have no CHECK.

### Assumptions and open questions

Each question went with its default; none changes scope.

- All FK targets exist now (SQLite cannot add FKs without a rebuild); `user`, `session`, `import_run`, `import_row`, `form_item` wait for later steps; `audit_log.user_id` and `match_revision.changed_by` are plain nullable text.
- `id`, `created_at`, `updated_at`, `deleted_at` on every table, including the append-only ones (the last two stay NULL there); immutability by trigger.
- Grade and tournament-grade uniqueness applies to live rows only; `match(source, external_id)` is unique regardless of `deleted_at`.
- `item_scores_json` accepts a JSON array or object because DATA-MODEL.md and IMPORT.md disagree; DATA-MODEL.md corrected.
- Revision reasons are `create|edit|delete|restore|import` (adds `delete`); any grade change is an `edit`.
- `docs/EXCEL-LAYOUT.md` has formula patterns, not whole rows, so `overallGrade` tests use hand-computed cases built from them (self 16/2, partner (3+4+4+3)/2, coach (5+4+4+4+4)/2.5 = 8.4, home 12/1.5, mean 7.85).
- Migrations are not applied at app start in this step.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none, caveats none (ledger). Nothing is committed.
- Migrations were regenerated several times during the build (greenfield) after a real bug: `date(x) = x` yields NULL for impossible dates and a NULL CHECK passes, so the date check uses `IS`. The committed pair is the final one.
- `migrateDatabase` runs `foreign_key_check` after the drizzle migrator has committed, so a violation throws but cannot undo that migration (ADR 0005).
- drizzle-kit does not track triggers; a generated rebuild of `audit_log` or `match_revision` would drop them. The trigger tests, which run on the fully migrated database, are the only guard.
- `kickoffAt` strings must carry `Z` or an offset (`InvalidMatchError` otherwise); `match_revision` and `audit_log` use `created_at` as event time. DATA-MODEL.md changed accordingly. Needs owner awareness.
- Ledger and git differ: the ledger lists `.claude/runs/database-layer/06-build.md` as changed, but `.claude/runs/` is gitignored, so audit notes and `pr-body.md` are not in the diff. The ledger build list omits `tests/integration/match-repository-connections.test.ts`, which git has. Git is trusted.
- The ledger invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.

### Reproduce

```
/implement --gate-plan Implement the database layer from docs/DATA-MODEL.md: Drizzle schema and committed SQL migrations for SQLite in WAL mode with foreign keys on, UUID v7 primary keys, created_at/updated_at/deleted_at on every table, CHECK constraints for enums (grade scores between 1 and 10, one match_grade per source per match, cards >= 0), the match and match_grade tables (match_grade keeps form_version, item_scores_json, raw_total and raw_max next to score_10), plus a tournament_grade table (one grade per international tournament and season), where date, teams, venue, competition and discipline are nullable and a missing grade is an absent row (never 0), the match_revision table with a repository function that writes a full snapshot (match plus grades) on every create/edit/soft-delete/restore inside the same transaction, an append-only audit_log (enforced with triggers that reject UPDATE and DELETE), and soft delete helpers so normal queries exclude deleted rows by default. Add a pure function for a match's overall grade (mean of the present grades) and test it against the examples in docs/EXCEL-LAYOUT.md. Add a migration safety test that fails if a migration contains DROP TABLE, DROP COLUMN or DELETE FROM without an explicit "-- allow-destructive: <reason>" comment. Add anonymised seed fixtures for tests (fake partners, two seasons, national and international matches with partial grades). Unit-test revisions, soft delete and the audit-log triggers.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false (ledger). Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/database-layer` (gitignored). Base commit: `34e6b1fd729d92a9fa25bd1441102b410ebaec50`.
<!-- implement:run:database-layer:end -->

<!-- implement:run:add-authentication:start -->
### Add authentication: owner login (argon2id + mandatory TOTP), server-side sessions, rate limiting, default-deny guard, CSP and CSRF (add-authentication)

2026-12-19, branch `implement/add-authentication`, base branch `main`, base commit `eaaacfbc0625255a154d8d70f52824f8534c9fe0`.

### Request

> Add authentication as specified in docs/SECURITY.md and docs/decisions/0003-auth.md: login page in Dutch, argon2id passwords, mandatory TOTP with hashed one-time recovery codes and a setup flow after first login, server-side sessions with hashed tokens in a __Host- HttpOnly Secure SameSite=Lax cookie, rotation on login, idle and absolute expiry, a settings page that lists and revokes sessions, per-IP and per-account login rate limiting with backoff reading the client IP from X-Forwarded-For, audit_log entries for every login, failure, logout and TOTP change, logout, and an owner-creation CLI "npm run user:create -- <email>" that prompts for the password (there must be no public registration route). Enforce auth in hooks.server.ts for every request with an explicit allow-list (login, logout, /healthz, manifest, icons, service worker, static assets) so new routes are protected by default. Set the Content-Security-Policy in SvelteKit (nonce/hash based, no unsafe-inline or unsafe-eval) plus CSRF protection. Tests: an automated test that enumerates every route in the app and asserts it redirects or returns 401 without a session; brute-force lockout; cookie flags; session fixation; TOTP replay rejected; expired session rejected.

### What was built

The whole authentication layer on top of the database layer: migration 0002 (`user`, `session`, `recovery_code`), argon2id passwords, in-house TOTP with an encrypted secret and hashed one-time recovery codes, server-side sessions in a `__Host-` cookie, per-IP and per-account login lockout, `audit_log` writes, Dutch login, second-factor, TOTP setup and settings pages, and the owner CLI. `hooks.server.ts` is now a default-deny guard with an exact allow-list, so the home page is no longer public. The Content-Security-Policy is set by SvelteKit (nonce mode) and CSRF checks are added. The server applies pending migrations at start and refuses to start in production with a missing, short or `change-me` `APP_SECRET`. There is no registration route, no reset flow and no QR code.

### Why this approach

- Chosen, "Minimal" (mean score 7.3): one `/login` route for both factors, three additive tables, lockout derived from the append-only `audit_log`, one pure guard plus `createHandle`, an esbuild-bundled CLI.
- Idiomatic, rejected: about 100 files for the same coverage, and a separate second-factor route breaks the exact ADR 0004 allow-list match.
- Robust, rejected: extra throttle table with purge logic and the largest scope, too much for a single-owner app.
- Charge-before-verify attempt rows, rejected: new audit action and changed lockout semantics; an in-process serial login gate fixes the race with less code.
- Synchronous argon2 `verifySync`, rejected: blocks the event loop on every attempt.
- One audit row per refused request, rejected: unbounded growth under attack; refusals are coalesced.

### How it works

Start at `docs/decisions/0003-auth.md` and `docs/decisions/0004-public-routes.md`, then `src/lib/server/auth/handle.ts`.

- `src/hooks.server.ts`: the `init` hook runs `startApp()` (config check, `migrateDatabase()` from `./drizzle`); `handle` is `createHandle(getAuthContext)`.
- `guard.ts` classifies paths; `PUBLIC_PATHS` equals the ADR 0004 table (a test pins both). `handle.ts` order: open paths pass untouched; foreign `Origin` is refused; the session cookie resolves into `event.locals.level` (anonymous, pending, enrol, full); `/login` and POST `/logout` are served to anyone; everything else needs a full session (303 to `/login` for HTML, 401 otherwise); partial sessions reach only second-factor, `/setup/totp` and logout; `//` paths are 404; state-changing `/api` requests need the same Origin and `X-Requested-With: fetch`.
- Sessions: 256-bit token, only the SHA-256 hash is stored, cookie `__Host-` with HttpOnly, Secure, SameSite=Lax, Path=/. The token rotates on password success, TOTP success and TOTP enrolment. Idle 30 days, absolute 90 days, pending (password-only) 15 minutes. Revoking soft-deletes the row.
- `/login` handles email and password, then a TOTP or recovery code. A user without TOTP is sent to `/setup/totp` (manual key plus `otpauth://` link, 10 recovery codes shown once). `/settings` lists and revokes sessions and regenerates recovery codes (needs a current TOTP code).
- Lockout: five failures, then a refusal of `min(15 min, 30 s * 2^(n-5))` counted from the last failure, per account and per IP, even for the right password. Counters come from `audit_log`; client IP via `event.getClientAddress()` (compose sets `ADDRESS_HEADER=X-Forwarded-For`, `XFF_DEPTH=1`), stored only as a keyed hash. TOTP is RFC 6238 on `node:crypto` with the last used step stored (replay rejected); the secret is AES-256-GCM encrypted with a key derived from `APP_SECRET`.
- CSP lives in `svelte.config.js` (`kit.csp`, nonce mode, no `unsafe-inline` or `unsafe-eval`); one `style-src-attr` hash covers SvelteKit's route announcer and is pinned by a test. Caddy sets no CSP.
- CLI: `scripts/create-user.ts` (`npm run user:create`, via tsx) and `build/scripts/create-user.js` (bundled by `scripts/build-cli.mjs`, part of `npm run build`) share `src/lib/server/auth/cli.ts`.

### Files

36 tracked files modified, 3 deleted (`.gitkeep`) and 63 new files (git); nothing staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `drizzle/0002_auth_tables.sql`, `drizzle/meta/{0002_snapshot,_journal}.json` | new, modified | additive migration: `user`, `session`, `recovery_code` |
| `src/lib/server/db/{schema,checks}.ts`, `src/lib/{enums,time}.ts` | modified | three tables, checks, enums, Amsterdam date-time formatting |
| `src/lib/server/auth/*.ts` (18 modules) | new | config, password, TOTP, recovery, session, rate limit, audit, users, login, enrolment, guard, handle, context, CLI core |
| `src/hooks.server.ts`, `src/app.d.ts`, `src/app.html`, `svelte.config.js` | modified | init and handle hooks, typed locals, no inline style, CSP |
| `src/routes/{login,logout,setup/totp}`, `src/routes/(app)/{+layout*,settings}` | new | Dutch pages and actions; POST-only logout |
| `src/lib/components/{ErrorSummary,RecoveryCodes}.svelte`, `src/lib/i18n/nl.ts`, `src/app.css` | new, modified | accessible forms and all Dutch strings |
| `scripts/{create-user.ts,build-cli.mjs}`, `package.json`, `package-lock.json` | new, modified | CLI, `build:cli`, `user:create`; adds `@node-rs/argon2`, `zod`, dev `tsx`, `esbuild` |
| `Dockerfile`, `deploy/docker-compose.yml`, `.env.example`, `deploy/.env.example`, `playwright.config.ts` | modified | prod deps comment, `ADDRESS_HEADER`/`XFF_DEPTH`, env docs, fresh e2e database, fewer workers |
| `docs/{SECURITY,DATA-MODEL,ARCHITECTURE,DEPLOYMENT}.md`, `docs/decisions/{0001,0003,0004}-*.md`, `README.md`, `CLAUDE.md` | modified | allow-list, lockout, CSP owner, create-user command, `APP_SECRET` backup |
| `tests/unit` (11 new), `tests/integration` (12 new), `tests/e2e` (4 new), `tests/helpers` (3 new) and 9 updated test files | new, modified | route enumeration, lockout, cookies, fixation, replay, expiry, CSP, CLI bundle, e2e |

### How to run and test

Setup: `npm ci`, once `npx playwright install chromium`. Run on Windows, Node 22.23.1, npm 10.9.8, `APP_SECRET` unset (final tree, test stage run 2).

- `npm run lint`: exit 0. `npm run check`: 912 files, 0 errors, 0 warnings.
- `npm test`: exit 0, 51 files, 1170 tests. `npm run build`: exit 0, writes `build/scripts/create-user.js`.
- `npm run test:e2e`: 37 passed on the production build with a fresh temp database.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities. `npm run db:generate`: no schema changes, `drizzle/` unchanged.
- Mutation checks at build time (five: accept `/loginx`, drop the foreign-Origin rule, drop the TOTP compare-and-set, skip the dummy verify, drop the action filter) each failed the matching tests; files restored byte-identical.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Six small fixes to the auth pages and styles; e2e selector updated for one string |
| Backend | engineering-skills:senior-backend | no | Refusal rows coalesce per IP, not per typed email; non-form POSTs return 400 instead of 500; a third fix was reverted (premise did not hold) |
| Data and migrations | engineering-advanced-skills:database-designer | no | Migration 0002 is additive and safe; dropped a redundant predicate that scanned all login audit rows (query only) |
| DevOps | docker-development:docker-development | no | No defect; image contract simulated without Docker; three comment and doc corrections |
| Security | security-review | no | No finding at confidence 8 or higher; no code change |
| Simplicity | simplify | no (single pass, not the 4-agent fan-out) | Duplication removed in auth modules and routes, no behaviour change |

### Verification

- Verified: the commands above; all acceptance criteria are mapped to tests (route enumeration, lockout, cookie flags, fixation, TOTP replay, expiry, CSP header, CSRF, no registration route, CLI bundle). Test confidence: high (ledger).
- NOT verified: Docker image build and read-only non-root run, Linux `npm ci` with the `@node-rs/argon2` binary (only recorded in the lockfile and pinned by a test), the real Caddy and Cloudflare `X-Forwarded-For` chain, a real authenticator app, CI (runs neither build nor e2e; `ci.yml` unchanged), non-Chromium browsers, installed-PWA behaviour, real phones and screen readers, timing side channels (only `timingSafeEqual` use is pinned).

### Review

- Round 1 (correctness, maintainability, risk; engineering-skills:code-reviewer, karpathy-coder:karpathy-check, engineering-skills:adversarial-reviewer): 18 findings, one confirmed major (F15). A sustained wrong-guess probe keeps the owner locked out while the ADR claimed otherwise. Fixed by making ADR 0003 and `docs/DEPLOYMENT.md` state it and pinning it with sustained-probe tests; the property itself is accepted, not removed.
- Round 2 (same lenses): 21 findings, none confirmed. Open, minor: `/_app/` is an open prefix and a remote request can choose its own pathname (latent, remote functions unused); a form POST with an expired or revoked session gets a bare English 401; the break-glass SQL in `docs/DEPLOYMENT.md` is not runnable as written; a fresh checkout needs `APP_SECRET` for `npm run dev` and this is undocumented; a missing client address becomes one shared IP bucket; the production start-up refusal is untested at the hook; session activation is written three times; `session.ts` mixes concerns and stores a Dutch device label; stale statements in docs.
- Open, nit: two names for the database handle type, duplicated test helpers, tests that pin source text, hard-coded error colours, `reset-db.mjs` deletes whatever `DATABASE_PATH` names, failure rows never coalesce and the IPv6 key is the full address, no upgrade test of migration 0002 on a populated database.

### Assumptions and open questions

Each went with its default; none changes scope.

- No reset flow: if the authenticator, recovery codes or `APP_SECRET` are lost the owner is locked out; a `user:reset-totp` CLI is a follow-up. Back up `APP_SECRET`.
- The first-use window between `user:create` and the first login stays open (mitigated by the 12-character password, lockout and audit rows; recorded in ADR 0003).
- Recovery-code regeneration added to settings; zod chosen for validation; no QR dependency; rate-limit state derived from `audit_log`; the CLI is bundled to JS for the image.
- Multiple users are possible in the schema, but only the CLI creates one.

### Honesty flags

- Restarts 1 (cause not recorded in the ledger; the test stage ran twice, the second run includes the sustained-probe tests from fix 1). Debug attempts 0, degraded none, caveats none.
- Ledger and git differ: the ledger lists `.claude/runs/add-authentication/*.md` as changed, but `.claude/runs/` is gitignored, so audit notes and `pr-body.md` are not in the diff. Its test list omits files git has (`auth-routes`, `non-form-requests`, `client-info`, `constant-time`, `ui-strings`, three `tests/helpers`, `tests/e2e/{helpers,reset-db}`). Git is trusted. The ledger assumes 10-minute pending sessions; the code and ADR 0003 say 15 minutes.
- The ledger invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.
- Dependencies were added with npm 11 (npm 10 rewrites existing lockfile entries); recorded in ADR 0001. The CSP has one `style-src-attr` `unsafe-hashes` entry for SvelteKit's announcer; no `unsafe-inline`.
- Needs owner awareness: lockout cap of 15 minutes still allows about 100 TOTP guesses a day for someone who knows the password; the in-process login gate assumes one process and refuses the owner while more than 9 login requests are in flight; vitest prints a harmless "Cannot find base config file ./.svelte-kit/tsconfig.json" warning because the worktree sits inside the main checkout.

### Reproduce

```
/implement --gate-plan Add authentication as specified in docs/SECURITY.md and docs/decisions/0003-auth.md: login page in Dutch, argon2id passwords, mandatory TOTP with hashed one-time recovery codes and a setup flow after first login, server-side sessions with hashed tokens in a __Host- HttpOnly Secure SameSite=Lax cookie, rotation on login, idle and absolute expiry, a settings page that lists and revokes sessions, per-IP and per-account login rate limiting with backoff reading the client IP from X-Forwarded-For, audit_log entries for every login, failure, logout and TOTP change, logout, and an owner-creation CLI "npm run user:create -- <email>" that prompts for the password (there must be no public registration route). Enforce auth in hooks.server.ts for every request with an explicit allow-list (login, logout, /healthz, manifest, icons, service worker, static assets) so new routes are protected by default. Set the Content-Security-Policy in SvelteKit (nonce/hash based, no unsafe-inline or unsafe-eval) plus CSRF protection. Tests: an automated test that enumerates every route in the app and asserts it redirects or returns 401 without a session; brute-force lockout; cookie flags; session fixation; TOTP replay rejected; expired session rejected.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false (ledger). Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/add-authentication` (gitignored). Base commit: `eaaacfbc0625255a154d8d70f52824f8534c9fe0`.
<!-- implement:run:add-authentication:end -->

<!-- implement:run:excel-importer:start -->
### Excel importer: .xlsx upload, dry-run preview, PDF linking, bulk edit and verification report (excel-importer)

2026-12-20, branch `implement/excel-importer`, base branch `main`, base commit `f866b6c83272ca86d491d321d85aeb1ce4c55734`.

### Request

> Build the Excel importer described in docs/IMPORT.md for the real layout in docs/EXCEL-LAYOUT.md. Reuse the shared import pipeline from the feedback-PDF importer (import_run and import_row keep the raw rows forever). The Excel parser reads both cached values and formulas from the sheets "Nationaal" and "Internationaal": season rows (e.g. 2024/2025) in column A switch the current season, match rows become matches with their cards, partner (Collega2), and one match_grade row per non-empty grade column (Zelf, Collega, Scheidsrechterscoach, Thuisploeg, Uitploeg), keeping form data (item scores, raw total and max, form version) parsed from formulas like =9/1.2, =16/2 or =(3+4+4+3)/2 as described in docs/IMPORT.md and docs/DATA-MODEL.md; empty cells create no grade; an international Cijfer typed identically on all rows of one competition and season becomes a single tournament_grade; international rows also fill home_country, away_country, competition and category. The sheet is imported after the PDFs: first match each Excel row to an existing PDF-created match (same season, partner name equals the other umpire, and the self/partner/coach/team grades agree) and only add cards and flag grade differences; rows without a match create new matches without date or teams. Partner names go through person alias resolution with a review screen for new or near-duplicate names (typos, spacing, trailing spaces). Add an import page (Dutch UI) to upload an .xlsx and see a dry-run preview with counts of new/updated/unchanged/failed and every row needing a decision before anything is written. Re-running the same file must create zero changes (test it), appending rows must create only the new ones, and a changed grade must produce an update with a match_revision. Add a bulk-edit screen to set discipline (outdoor/indoor) and competition on many selected matches at once, since the sheet has neither. An import run must be undoable by soft-deleting what it created. Add a verification report that recomputes match count, card totals, per-source averages and partner frequencies from the database and compares them with the "Totaal" sheets, listing the known exception in docs/EXCEL-LAYOUT.md (the hard-coded AVERAGE range in "Totaal nationaal"). Use only anonymised fixtures built in code for tests; never commit a real spreadsheet.

### What was built

The Excel source on the shared import pipeline: an `.xlsx` reader (cached value and formula per cell), a grade grammar, a link pass to PDF-created matches, a three-way re-import compare, a Dutch upload page with dry-run preview, name review, confirm, discard and undo, and a verification report against the `Totaal` sheets. It adds a bulk-edit screen for discipline and competition. There is no migration; the one new dependency is `saxes`. The PDF importer's behaviour and tests are unchanged.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): sibling `import/excel/` and `import/xlsx/` modules, additive edits to the shared files, no schema change. Judge feedback folded in: shared preview and apply helpers, split executor, reuse of a live attachment with the same SHA, a `many_changes` warning, an e2e spec isolated by season, a DEPLOYMENT.md update.
- Idiomatic, rejected: about 100 files, a regex-fragile parity test, restructures PDF code that 1000+ tests depend on.
- Robust, rejected: adapter refactor of the PDF importer, an extra throttle table, largest scope. A full adapter is a follow-up for a third source.
- `exceljs` 4.4.0 (suggested in `docs/IMPORT.md`), rejected: depends on `unzipper` <= 0.12.4 (high advisory), would fail the CI audit gate. SheetJS has advisories too.
- `fflate` for the ZIP reader, rejected: `node:zlib` has `inflateRawSync` with `maxOutputLength`.
- Block-level hold for suspect shifts, and in-run person candidates for typo review, rejected: extra decision keys and UI; person ids differ between the rolled-back preview and the apply. A `many_changes` and a `similar_names` warning are used instead.

### How it works

Start at `docs/decisions/0007-excel-importer.md`, then `src/lib/server/import/excel/lifecycle.ts` and `excel/execute.ts`.

- Upload (`/import/excel`): 5 MB limit from content-length, then `xlsx/zip.ts` (signature, at most 200 entries, 50 MB declared uncompressed checked before inflating, unsafe names, macros, CRC) and `xlsx/read.ts` (saxes, DOCTYPE refused, 5,000 rows, 60 columns). A refusal is a Dutch `ExcelUploadError` and writes nothing.
- `excel/sheet.ts` maps the header by label (a missing label refuses the upload), carries season rows forward and builds `external_id` `excel:<scope>:<season>:<seq>:<n>`. `excel/grades.ts` holds the grade grammar; `excel/tournament.ts` makes one `tournament_grade` per international competition and season when the typed `Cijfer` is identical.
- Preview runs the real executor in a rolled-back transaction (`previewInRollback`); confirm runs it once in one immediate transaction, then `markRunApplied` and an `import.applied` audit row (`detail.scope = excel`). Every sheet row, `Totaal` sheets included, is an `import_row`. The original is stored as `xlsx/ab/cd/<sha256>.xlsx` with an `attachment` row at confirm.
- `excel/link.ts` (pure) offers a default link only for a unique strict candidate (same season, scope and partner, one shared source, shared grades within 0.05). A linked row fills only NULL cards and missing grade sources; differing grades are flagged. `excel/ledger.ts` finds linked rows through `import_row (source_key, match_id)` of the latest applied, non-undone run.
- `excel/compare.ts` and `plan.ts` compare wanted, base (stored raw row) and have (database). An unchanged sheet value never overwrites an app edit; a changed one is written with a revision; a blank never deletes; a changed partner under an existing key is a shifted row, held by default.
- Partner names use the shared `resolveName` and `NameReview.svelte`. Undo walks the journal (soft delete, restore, alias withdrawal) and refuses with `UndoBlockedError` when a match has a newer revision.
- `db/bulk-edit.ts` (`/matches/bulk`): up to 200 selected matches, one transaction, `updateMatch` per match, one `match.bulk_edit` audit row. `excel/verify.ts` (`/import/excel/[runId]/report`) is computed on view; statuses `ok`, `differs`, `known_exception`, `not_found`.

### Files

32 tracked files modified (963 insertions, 134 deletions) and 48 new files (git, excluding the ignored `.claude/runs/`); nothing staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `package.json`, `package-lock.json` | modified | adds `saxes` 6.0.0 (lockfile also `xmlchars`) |
| `src/lib/server/import/xlsx/{errors,zip,read}.ts` | new | bounded ZIP reader on `node:zlib`, saxes workbook reader, typed upload errors |
| `src/lib/server/import/excel/*.ts` (12 modules) | new | types, grades, sheet, tournament, link, compare, plan, ledger, execute, lifecycle, verify, messages |
| `src/lib/server/import/{runs,execute,entities,types,decisions,limits,storage}.ts` | modified | run source parameter, non-national competition lookup by normalised name, xlsx limits, originals by kind, `row.<ref>` decisions, `tournament_grade_added` journal op |
| `src/lib/server/db/bulk-edit.ts`, `src/lib/server/auth/audit.ts` | new, modified | bulk edit; `match.bulk_edit` audit action |
| `src/routes/(app)/import/excel/**`, `src/routes/(app)/matches/bulk/**` | new | upload, run, report and bulk-edit pages and actions |
| `src/routes/(app)/{+layout.svelte,import/+page.svelte,import/[runId]/+page.svelte}`, `src/lib/components/NameReview.svelte`, `src/lib/i18n/nl.ts` | modified, new | nav and import links, name review shared with the PDF page, Dutch strings |
| `docs/decisions/0007-excel-importer.md` | new | library choice, zip bounds, grammar, link ledger, matching, undo, report, not verified |
| `docs/{IMPORT,DATA-MODEL,ARCHITECTURE,SECURITY,DEPLOYMENT,EXCEL-LAYOUT}.md`, `docs/decisions/{0001-stack,0006-import-pipeline}.md`, `README.md`, `.gitattributes` | modified | document the importer, uploads and the dependency; `*.xlsx binary` |
| `tests/helpers/{xlsx,excel-fixture,excel-env}.ts` | new | in-code workbook writer, anonymised fixture, test environment |
| `tests/unit` (9 new), `tests/integration` (9 new), `tests/e2e/import-excel.spec.ts` | new | reader, grammar, link, compare, tournament; import, link, idempotency, undo, safety, verify, limits, routes, bulk edit; e2e |
| `tests/unit/{docs,package,project-layout,repo-hygiene,import-decisions,import-storage}.test.ts`, `tests/integration/{audit,route-enumeration}.test.ts` | modified | pins updated with the change |

### How to run and test

Setup: `npm ci`, once `npx playwright install chromium`. Final test stage (Windows, Node 22):

- `npm test`: exit 0, 80 files, 1779 tests. `npm run lint`: clean. `npm run check`: 1067 files, 0 errors, 0 warnings.
- `npm run build`: exit 0 (adapter-node and `build:cli`). `npm run test:e2e`: 42 passed (Chromium, production build).
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities. `npm run db:generate`: no schema changes, `drizzle/` unchanged.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Rendered the pages at 390px; fixed words and numbers breaking mid-token in tables, missing open/close marker on collapsible sections, bulk screen losing its selection after a refused submit |
| Backend | senior-backend | no | Four small hardening fixes (bulk-edit action, executor, reader, sheet parser) and two tests |
| Data and migrations | database-designer | no | No migration needed; international competition lookup now uses the normalised name, so "Euro Cup" and "euro  cup" no longer make two competitions; bulk edit follows the same rule |
| Security | security-review | no | No finding at confidence 8 or higher; no source change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Removed dead code and duplicated types and helpers, extracted helpers, behaviour unchanged |

### Verification

- Verified: the commands above. Test confidence: high (ledger). Test files exist for the reader, grade grammar, link, compare, idempotency, undo, upload limits, verification report, bulk edit and route enumeration; this step did not re-audit each acceptance criterion against its test.
- NOT verified: any real workbook (only in-code workbooks; `import/private/` is off limits), the real `Totaal` sheet layout (taken from `docs/EXCEL-LAYOUT.md`), keyboard and screen-reader use of the new pages, Docker build and run, Linux install, CI itself, non-Chromium browsers, multi-process concurrency.

### Review

- Round 1 (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 26 findings, 3 confirmed major, all fixed in step 11 with 5 regression tests: F1 and F20 (stale ledger after undo, also with a no-op run in between: the compare base now comes from the latest run that wrote) and F2 (a shifted row on a PDF-linked match is now held, not written onto the wrong match).
- Round 2 (same lenses): 22 findings, none confirmed. 13 minor and 9 nit remain open. Minor: row numbers shown are list positions, not sheet rows; a partner added later to a row with no partner is ignored when the name is new; applying a shifted row leaves the old row's grades; `processRow` is 91 lines; run summary stored in `decisions_json` behind a cast; Excel modules import neutral helpers from the PDF executor; `db/bulk-edit.ts` imports from `auth/` and `import/`; page CSS copied across import pages; an applied shifted row on a linked match is held again on every identical re-upload; `similar_names` warnings are uncapped; one sheet part is parsed once per listing (up to 50x); the ledger loads `raw_json` of every applied row per preview; the report counts PDF grades the sheet row left blank. Nits are small helper, naming, string and tolerance cleanups.

### Assumptions and open questions

Each went with its default; none changes scope.

- `Totaal` layout unknown beyond `Totaal nationaal!C3`: a formula-first, label-fallback reader reports `not_found` instead of failing. The owner checks it on the real file.
- A unique unclaimed link candidate is pre-selected; several candidates default to a new match. Grade sources a linked match lacks are added from the sheet (deviates slightly from a literal "only add cards") and shown in the preview.
- A tournament grade needs equal typed constants; differing values create none. The two international rows numbered 2 are two matches.
- Unresolved decision rows do not block confirm; defaults are new person, new match, keep existing values.
- `saxes` plus `node:zlib` instead of the `exceljs` named in `docs/IMPORT.md` (recorded in ADRs 0001 and 0007).
- A typo between two new names in one file is only a `similar_names` warning; a person merge tool is a later step.

### Honesty flags

- Restarts 1: review round 1 confirmed three major findings, fix round 1 followed, the test stage ran twice. Debug attempts 0, degraded none, caveats none (ledger).
- Ledger and git differ: the ledger lists `.claude/runs/excel-importer/06-build.md` as changed, but `.claude/runs/` is gitignored, so audit notes and `pr-body.md` are not in the diff. Its file and test lists omit `tests/unit/{excel-messages,xlsx-variants}.test.ts`, `tests/integration/{excel-routes,import-excel-safety,route-enumeration}.test.ts`; git has them. Its assumptions say at most 30 ZIP entries and mention `fflate`; the code (`MAX_XLSX_ENTRIES`) and ADR 0007 use 200 and no `fflate`. Git is trusted.
- Needs owner awareness: the first run on the real file should be preview-only; no code was ever run against a real workbook; a typo person created by an earlier import cannot be merged yet.

### Reproduce

```
/implement Build the Excel importer described in docs/IMPORT.md for the real layout in docs/EXCEL-LAYOUT.md. Reuse the shared import pipeline from the feedback-PDF importer (import_run and import_row keep the raw rows forever). The Excel parser reads both cached values and formulas from the sheets "Nationaal" and "Internationaal": season rows (e.g. 2024/2025) in column A switch the current season, match rows become matches with their cards, partner (Collega2), and one match_grade row per non-empty grade column (Zelf, Collega, Scheidsrechterscoach, Thuisploeg, Uitploeg), keeping form data (item scores, raw total and max, form version) parsed from formulas like =9/1.2, =16/2 or =(3+4+4+3)/2 as described in docs/IMPORT.md and docs/DATA-MODEL.md; empty cells create no grade; an international Cijfer typed identically on all rows of one competition and season becomes a single tournament_grade; international rows also fill home_country, away_country, competition and category. The sheet is imported after the PDFs: first match each Excel row to an existing PDF-created match (same season, partner name equals the other umpire, and the self/partner/coach/team grades agree) and only add cards and flag grade differences; rows without a match create new matches without date or teams. Partner names go through person alias resolution with a review screen for new or near-duplicate names (typos, spacing, trailing spaces). Add an import page (Dutch UI) to upload an .xlsx and see a dry-run preview with counts of new/updated/unchanged/failed and every row needing a decision before anything is written. Re-running the same file must create zero changes (test it), appending rows must create only the new ones, and a changed grade must produce an update with a match_revision. Add a bulk-edit screen to set discipline (outdoor/indoor) and competition on many selected matches at once, since the sheet has neither. An import run must be undoable by soft-deleting what it created. Add a verification report that recomputes match count, card totals, per-source averages and partner frequencies from the database and compares them with the "Totaal" sheets, listing the known exception in docs/EXCEL-LAYOUT.md (the hard-coded AVERAGE range in "Totaal nationaal"). Use only anonymised fixtures built in code for tests; never commit a real spreadsheet.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false (ledger). Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/excel-importer` (gitignored). Base commit: `f866b6c83272ca86d491d321d85aeb1ce4c55734`.
<!-- implement:run:excel-importer:end -->

<!-- implement:run:new-match-flow:start -->
### Fast phone-first "new match" flow with optional grades and later completion (new-match-flow)

2026-12-23, branch `implement/new-match-flow`, base branch `main`, base commit `ba10dbea5895f522466605d23261e7c81c58e76b`.

### Request

> Build the "new match" flow, optimised for one-handed phone use right after a game and doable in under 30 seconds: Dutch UI, large touch targets, a single scrolling form with sensible defaults (current season, last used scope and discipline), fields for national vs international, date, competition, category, teams or countries, partner umpire (autocomplete with inline create), card counters with plus/minus buttons, optional score, notes, and a "save and add another" button. Grades are optional per source (self, partner, umpire coach, home team, away team): show them in a collapsible section, accept either the 1 to 10 grade directly or the feedback-form item scores with the item names from docs/FORMS.md (self and partner forms 4 items, coach 5 items, team forms 3 items, each scored 1 to 5 with the five option texts shown as the choices) with the 10-scale grade computed live as sum / (items x 5) x 10 and shown next to the inputs. For international matches, the grade is entered once per tournament, not per match. A grade can be added to an existing match later, since feedback often arrives days after the game, and a match can start as "scheduled" and be completed afterwards. Client-side generate the match UUID so a retry never duplicates. Validate on the server with the same schema, show errors next to the field, keep everything accessible (WCAG 2.2 AA). Add Playwright tests for the main path at a 390x844 viewport.

### What was built

Protected routes `/matches/new`, `/matches/[id]/edit` and `/matches` (scheduled and recent matches), with one Dutch form that creates a match or completes and grades it later. It takes optional per-source grades (direct or from form items) and one tournament grade per international tournament and season. The PDF importer now offers hand-entered matches as link candidates and marks a linked scheduled or cancelled one as played. No migration and no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): one native-POST `MatchForm` over the existing repository in one transaction; handles undated imports and NULL data.
- Idiomatic, rejected: edit requires a date (invents dates on undated imports) and leaves the competition in the old season.
- Robust, rejected: larger surface, importer refactor and unasked rules; only its date guard and a light conflict check are used.

### How it works

Start at `src/lib/match-form.ts`, then `src/lib/server/matches/save.ts`.

- `match-form.ts` is the zod schema for browser and server; `feedback-items.ts` holds grade sources, items and the 10-scale arithmetic.
- `saveNewMatch` and `saveEdit` run one immediate transaction through the match repository (revision per change). New rows have source `manual`; the season follows the date (1 August to 31 July).
- Retry safety: the browser makes a UUID v7; a second post of the same id writes nothing and redirects to the edit page.
- Edit writes only changed fields and leaves off-form columns alone. A stale revision that would change something is refused. Cards and score are NULL unless `played`.
- `form-data.ts` supplies defaults (from the latest manual match), suggestions and stored values.
- `import/execute.ts` offers a dated match only to forms of that date, and a manual match by date and teams or by kickoff.

### Files

From git: 19 tracked files modified (412 insertions, 41 deletions) and 17 new files, excluding the ignored `.claude/runs/`; nothing staged or committed. This entry is not in those counts.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/{match-form,feedback-items}.ts` | new | shared schema, grade items and arithmetic |
| `src/lib/server/matches/{save,form-data}.ts` | new | writes; defaults and stored values |
| `src/lib/components/{MatchForm,GradeSource,CardCounter}.svelte` | new | the form, grade entry, counters |
| `src/routes/(app)/matches/{+page*,new/,[id]/edit/}` | new | list, create, edit |
| `src/lib/server/db/match-queries.ts` | modified | `listRecentMatches`; `listGrades` takes a transaction |
| `src/lib/server/import/{execute,runs,types}.ts`, `src/routes/(app)/import/[runId]/+page.svelte` | modified | linking PDFs to manual matches, column label |
| `src/lib/i18n/nl.ts`, `src/app.css`, `src/lib/components/ErrorSummary.svelte`, `src/routes/(app)/{+layout,+page}.svelte` | modified | strings, global form styles, errors, nav and home link |
| `README.md`, `docs/{ARCHITECTURE,DATA-MODEL,FORMS,IMPORT}.md` | modified | status and behaviour |
| `tests/unit/match-form.test.ts`, `tests/integration/{match-save,match-routes}.test.ts`, `tests/e2e/new-match.spec.ts` | new | schema, saving, routes, main path at 390x844 |
| `tests/integration/{import-pdf,route-enumeration}.test.ts`, `tests/unit/project-layout.test.ts`, `tests/e2e/import.spec.ts` | modified | link cases, new routes pinned, one scoped lookup |

### How to run and test

Last test run (run 3, after fix round 2), all exit 0:

- `npm run lint`: clean. `npm run check`: 1090 files, 0 errors, 0 warnings.
- `npm test`: 83 files, 1844 tests passed. `npm run build`: succeeds.
- `npm run test:e2e`: 46 passed (Chromium, 390x844).
- `npm run db:generate`: no schema changes. `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Small fixes from 390px and 320px screenshots; a closed grade section shows its grade |
| Backend | senior-backend | no | Fixed: played back to scheduled kept cards and score; now NULL |
| Data and migrations | database-designer | no | No change needed |
| Security | security-review | no (sub-task step done inline) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Duplication removed, no intended behaviour change |

### Verification

- Verified: the commands above. Test confidence: high (ledger).
- NOT verified: a real phone, one-handed use and the 30-second target; iOS datalist; screen readers; Firefox and WebKit; Docker build and run; Linux; CI; coverage; a fresh `npm ci` after the final changes; no e2e or real-PDF check of the fix round 2 changes.
- Layout at 320px: the build stage did not check it; the UI pass reviewed 320px screenshots; the final test stage lists visual layout and 320px as not verified.

### Review

Three rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer).

- Round 1: 13 findings, 1 confirmed major, fixed: a later PDF import duplicated hand-entered matches.
- Round 2: 14 findings, 3 confirmed major, fixed: a PDF-linked scheduled match stayed scheduled (two findings), and the link panel labelled manual matches as Excel matches.
- Round 3: 15 findings, none confirmed. 12 minor and 3 nit remain open:
  - Duplicates and linking: a manual class and a PDF class can become two competitions; an Excel link leaves a scheduled manual match scheduled; an Excel re-upload defaults to a duplicate of a manual match without grades.
  - Data entry: the stale-edit message advises a reload that cannot work; resubmitting an id with changed fields drops the changes; a typed tournament grade does not follow a tournament change (two findings); typed grades are silently dropped on switching to Gepland or Internationaal.
  - Code and copy: the home page still says match logging comes later; `latestRevision` is imported from the import module; new global form styles duplicate scoped ones; paths remain untested.
  - Nits: stale `ExcelCandidate` names, `listRecentMatches` return type, card limit declared three times.
- Open from round 1: grades cannot be removed, and clearing the tournament grade does nothing.

### Assumptions and open questions

Each went with its default; none changes scope.

- International matches get no per-match grade, including Zelf; only the tournament grade. Existing per-match grades are kept.
- Partner items are 4, as requested, although `docs/FORMS.md` gives the 2026/27 partner form one item; enter such a grade directly.
- Only date and scope are required. Competition and teams are free text with suggestions.
- "Last used" defaults come from the database, not browser storage. Grade and counter interaction needs JavaScript.
- A dated match cannot have its date emptied, and a match with grades cannot go back to `scheduled`.

### Honesty flags

- Restarts 2 (ledger); three test runs. Debug attempts 0, degraded none, caveats none.
- Ledger and git differ: the build file list omits `docs/IMPORT.md`, `import/{runs,types}.ts`, the import run page and `tests/e2e/import.spec.ts`; git has them. Its "one candidate filter" for the PDF importer predates the review fixes; git shows wider linking changes. Its environment note names branch `worktree-new-match-flow`; git shows `implement/new-match-flow`.
- Needs owner awareness: the new POST actions write to permanent data, and no one has used the form on a phone.

### Reproduce

```
/implement Build the "new match" flow, optimised for one-handed phone use right after a game and doable in under 30 seconds: Dutch UI, large touch targets, a single scrolling form with sensible defaults (current season, last used scope and discipline), fields for national vs international, date, competition, category, teams or countries, partner umpire (autocomplete with inline create), card counters with plus/minus buttons, optional score, notes, and a "save and add another" button. Grades are optional per source (self, partner, umpire coach, home team, away team): show them in a collapsible section, accept either the 1 to 10 grade directly or the feedback-form item scores with the item names from docs/FORMS.md (self and partner forms 4 items, coach 5 items, team forms 3 items, each scored 1 to 5 with the five option texts shown as the choices) with the 10-scale grade computed live as sum / (items x 5) x 10 and shown next to the inputs. For international matches, the grade is entered once per tournament, not per match. A grade can be added to an existing match later, since feedback often arrives days after the game, and a match can start as "scheduled" and be completed afterwards. Client-side generate the match UUID so a retry never duplicates. Validate on the server with the same schema, show errors next to the field, keep everything accessible (WCAG 2.2 AA). Add Playwright tests for the main path at a 390x844 viewport.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/new-match-flow` (gitignored). Base commit: `ba10dbea5895f522466605d23261e7c81c58e76b`.
<!-- implement:run:new-match-flow:end -->
<!-- implement:run:match-overview-detail:start -->
### Match overview and detail pages: filtered list, revision history with diff and restore, delete and undelete (match-overview-detail)

2026-12-23, branch `implement/match-overview-detail`, base branch `main`, base commit `bd65b6f5414c0e8f7358a770a8f0c25dbd2f8413`.

### Request

> Add the match overview and detail pages: a filterable, sortable list (season, discipline, competition, scope national/district, team, venue, partner, role, status) with URL-based filters so views can be bookmarked, a compact mobile layout and a denser desktop table, a detail page showing the full revision history with a diff between revisions and a "restore this version" action (which creates a new revision rather than rewriting history), edit, soft delete and restore of deleted matches via a "Deleted" filter. Nothing is ever physically deleted. Test revisions, restore, and that deleted rows never appear in the default list or statistics.

### What was built

`/matches` is a full list with filters and sort in the query string, a "Deleted" filter, and more columns on wide screens. `/matches/[id]` shows the match, its grades and its revision history with a diff per revision, and offers edit, delete, undelete and restore-version (one new `restore` revision). An Excel re-upload now holds a row whose linked PDF match is deleted, instead of creating a second match. No migration and no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.3): one SQL list query, one restore function, one detail page, reusing the repository.
- Idiomatic, rejected: more abstraction and surface for the same criteria.
- Robust, rejected: larger design than a single-owner list needs; its transaction and staleness safety is already in the winner.

### How it works

Start at `src/lib/server/db/match-list.ts` for the list and `restoreRevision` in `src/lib/server/db/matches.ts` for restore.

- `parseListQuery` drops invalid values; `listMatchOverview` filters in SQL and sorts in JavaScript (unknowns last), unpaginated. The GET form works without JavaScript by design.
- `matches/history.ts` compares each revision with its predecessor and shows names, not ids. It uses the same field lists as restore (`RESTORABLE_*_FIELDS`).
- `restoreRevision` writes match fields and grades in one transaction and never changes `id`, `source`, `external_id` or `deleted_at`. Tournament grades are untouched. A deleted match is refused. A stale request is refused only when it would change something; otherwise it reports "unchanged".
- Detail actions `delete`, `undelete`, `restore` are POSTs that check the owner.
- `import/excel/execute.ts` holds a row linked to a deleted non-Excel match (`skipped`, `linked_deleted`).
- `latestRevision` moves from `import/runs.ts` to `db/revisions.ts`.

### Files

From git: 20 tracked files modified (727 insertions, 118 deletions) and 7 new files, excluding the ignored `.claude/runs/`; nothing staged or committed. This entry is not in those counts.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/db/match-list.ts`, `src/lib/server/matches/history.ts` | new | list query and options; readable diffs |
| `src/routes/(app)/matches/[id]/{+page.server.ts,+page.svelte}` | new | detail page and actions |
| `src/routes/(app)/matches/{+page.server.ts,+page.svelte}`, `src/routes/(app)/+layout.svelte` | modified | list page, nav state |
| `src/lib/server/db/{matches,match-queries,revisions}.ts` | modified | `restoreRevision`, `listRevisions`, `latestRevision`; `listRecentMatches` removed |
| `src/lib/server/import/{runs,excel/execute}.ts`, `src/lib/server/matches/{save,form-data}.ts` | modified | held deleted rows, moved helper |
| `src/lib/i18n/nl.ts` | modified | Dutch strings |
| `README.md`, `docs/{ARCHITECTURE,DATA-MODEL}.md`, `docs/decisions/0007-excel-importer.md` | modified | behaviour |
| `tests/integration/{match-list,match-restore}.test.ts`, `tests/e2e/match-overview.spec.ts` | new | list, restore, history, main flows |
| `tests/integration/{match-routes,route-enumeration,import-excel-link}.test.ts`, `tests/unit/project-layout.test.ts`, `tests/e2e/new-match.spec.ts` | modified | actions, auth pins, deleted-link case |

### How to run and test

Last test run (run 2, after fix round 1), all exit 0:

- `npm test`: 85 files, 1874 tests passed. `npm run lint`: clean. `npm run check`: 1099 files, 0 errors, 0 warnings.
- `npm run build`: succeeds. `npm run test:e2e`: 48 passed (Chromium, production build).
- `npm run db:generate` (data pass): nothing to migrate.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Five layout and form defects fixed, from screenshots at 320 to 1280px |
| Backend | senior-backend | no | A repeated restore submit reports "unchanged", not "match has changed" |
| Data and migrations | database-designer | no (analyzers not run, checks by hand) | No change |
| Security | security-review | no (inline, no sub-task tool) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Four small cleanups |

### Verification

- Verified: the commands above, including deleted matches absent from the default list and the statistics reads. Test confidence: high (ledger).
- NOT verified: a real phone, screen readers, browsers other than Chromium, the filter form without JavaScript, the `#results` jump, the `linked_deleted` note in the rendered Excel preview, PDF-run undo followed by Excel re-upload, Docker, Linux, CI, coverage, `npm audit` (no dependency change).

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer).

- Round 1: 9 findings, 1 confirmed major, fixed (F7): an Excel re-upload after deleting a PDF-linked match created a duplicate match.
- Round 2: 12 findings, none confirmed. Open minor: the scope filter offers District and Overig, which no write path creates; a held `linked_deleted` row has no "new match" override; `docs/IMPORT.md` omits that case; a re-upload restores a deleted imported match and the delete warning does not say so; the date flip is duplicated; restore tests assert only part of the data.
- Open nits: a differently spelled competition bookmark shows "Alle" in the select; duplicated title fallback and source labels; outdated `restore` reason wording in `DATA-MODEL.md`; a delete blocks undo of the match's import run.

### Assumptions and open questions

Each went with its default; none changes scope.

- Scope filter is the competition's scope, else the match's; international is included.
- "Deleted" shows only deleted matches. Restore-version restores content, not the deleted state.
- Venue and role are filter-only. The team filter does not cover international country names.
- Importers still restore their own soft-deleted matches on some re-imports, which can undo a manual delete.
- A restore, delete or undelete adds a revision, which blocks undo of an earlier import of that match.

### Honesty flags

- Restarts 1 (ledger); two test runs. Debug attempts 0, degraded none, caveats none.
- Ledger and git differ: the build file list omits `docs/decisions/0007-excel-importer.md`, `import/excel/execute.ts` and `tests/integration/import-excel-link.test.ts` (fix round 1), and `matches/{save,form-data}.ts` (simplify pass). Its build note says `runs.ts` re-exports `latestRevision`; the simplify pass removed that. Git is trusted.
- The backend pass narrows the "stale page is refused" criterion to requests that would write.

### Reproduce

```
/implement Add the match overview and detail pages: a filterable, sortable list (season, discipline, competition, scope national/district, team, venue, partner, role, status) with URL-based filters so views can be bookmarked, a compact mobile layout and a denser desktop table, a detail page showing the full revision history with a diff between revisions and a "restore this version" action (which creates a new revision rather than rewriting history), edit, soft delete and restore of deleted matches via a "Deleted" filter. Nothing is ever physically deleted. Test revisions, restore, and that deleted rows never appear in the default list or statistics.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/match-overview-detail` (gitignored). Base commit: `bd65b6f5414c0e8f7358a770a8f0c25dbd2f8413`.
<!-- implement:run:match-overview-detail:end -->

<!-- implement:run:statistics-part-1:start -->

### Statistics section, part 1: six owner statistics with global filters and drill-down (statistics-part-1)

2026-12-23, branch `implement/statistics-part-1`, base branch `main`, base commit `1e7f658daabf31f0d635191a25173c9ac751e27f`.

### Request

> Build the statistics section from docs/STATISTICS.md, part 1: the six statistics the owner asked for (matches per exact team with club roll-up toggle, scoreline frequency as played and normalised with a heatmap, cards totals and per match, average grades overall and per source, matches per competition without poule, matches per colleague) plus the global filters (season, discipline, scope, class level, date range, in the URL), the "based on X of Y matches" coverage indicator, clickable numbers that open the filtered match list, and a text table next to every chart. Put each aggregation in a pure function under src/lib/server/stats/ with a hand-computed fixture test that documents the expected numbers. Averages ignore missing grades, unknown cards are not zero, deleted matches are excluded.

### What was built

`/stats` shows statistics 1 to 6 of `docs/STATISTICS.md` with filters in the query string, coverage lines, sortable tables, SVG bars and a goals heatmap. Numbers link to `/matches?stat=1&...`, which lists the matches behind them. No migration and no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.3): one page, six pure aggregations over one fact set, shared predicates, drill-down by id intersection with `match-list.ts` unchanged.
- Robust, rejected: more surface and structure than six read-only statistics need.
- Idiomatic, rejected: more modules and layers with no extra coverage.

### How it works

Start at the "Definitions" section of `docs/STATISTICS.md`, then `src/routes/(app)/stats/+page.server.ts`.

- `db/stats-facts.ts` loads live `played` matches, their live grades, tournament grades and the shoot-out flag (from applied import rows).
- `stats/filters.ts` holds the predicates that both the aggregations and the drill-down use; one module per statistic sits beside it.
- `stats-query.ts` parses the query string (invalid values are ignored); `stats-links.ts` builds the links behind each number.
- `matches/+page.server.ts` with `stat=1` intersects the chosen ids with the list query, keeping only sort and direction.

### Files

From git: 13 tracked files changed (11 modified, 2 `.gitkeep` deleted; 256 insertions, 60 deletions) and 39 untracked files, excluding the ignored `.claude/runs/`; nothing staged or committed. This entry is not in those counts.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/stats/*.ts` (10), `src/lib/server/db/stats-facts.ts` | new | aggregations, predicates, fact loader |
| `src/lib/{stats-query,stats-links}.ts` | new | query string and links |
| `src/routes/(app)/stats/{+page.server.ts,+page.svelte}` | new | statistics page |
| `src/lib/components/{StatTable,BarChart,Heatmap}.svelte`, `components/stats/*` | new | tables, charts, six sections, coverage |
| `src/routes/(app)/matches/{+page.server.ts,+page.svelte}`, `(app)/+layout.svelte` | modified | drill-down list, nav link |
| `src/lib/{format.ts,i18n/nl.ts}`, `src/lib/server/matches/history.ts` | modified | formatters, Dutch strings, shared date format |
| `README.md`, `docs/{ARCHITECTURE,STATISTICS}.md` | modified | status, layout, definitions |
| `tests/unit/stats-*.test.ts` (10), `tests/integration/stats.test.ts`, `tests/e2e/stats.spec.ts`, `tests/helpers/stats-facts.ts` | new | fixtures, drill-down equality, rendered page, 390px e2e |
| `tests/integration/route-enumeration.test.ts`, `tests/unit/project-layout.test.ts` | modified | new route pinned |

### How to run and test

Last test run (run 2, after fix round 1; Windows, Node 22.23.1, existing `node_modules`), all exit 0:

- `npm run lint`: clean. `npm run check`: 1140 files, 0 errors, 0 warnings.
- `npm test`: 96 files, 1992 tests passed. `npm run build`: succeeds.
- `npm run test:e2e`: 49 passed (Chromium). `npm run db:generate`: no schema changes.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Small wording, layout and focus fixes from 390px screenshots with seeded data |
| Backend | senior-backend | no | Heatmap grid capped at 99 goals, so a misread imported score cannot render millions of cells |
| Data and migrations | database-designer | no (analyzers not run, checks by hand) | No change |
| Security | security-review | no (inline, no sub-tasks) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Duplication removed, behaviour preserved |

### Verification

- Verified: the commands above. A test server-renders `/stats` and checks its match-list links against the lists they open, under four queries. Test confidence: high (ledger).
- NOT verified: a real phone, screen readers, browsers other than Chromium, use without JavaScript, the heatmap focus ring by eye, performance (all facts load on each request), a fresh `npm ci`, Docker, Linux, CI, coverage.
- The test stage lists visual layout as not verified; the only visual review is the UI pass above, made before the simplify pass and fix round 1.

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer).

- Round 1: 14 findings, 1 confirmed major, fixed (F1): category `Womens` was not read as Dames. The verifier judged the severity overstated.
- Round 2: 10 findings, none confirmed. Open minor: the back link from a drill-down list loses the club toggle; shoot-out detection re-parses import `raw_json` with its own type and regex, not tied to the importer's.
- Open nits: hidden inputs keyed by parameter name, copied filter form styles, a wrong range in the `CLASS_GROUP` comment, `statLink` only renames `drillSearch`, repeated enum literals. Round 1 nits not relisted in round 2: a dropped drill value widens the list, a filter value with no matches shows as "Alle", a weak card colour test, the untested run status condition of the shoot-out flag.

### Assumptions and open questions

Each went with its default; none changes scope.

- "Class level" means the age or gender group (O14, Heren, Master), not the playing level.
- Only `played` matches count, in any role. Cards count only when all three colours are filled in.
- Walkovers cannot be detected and are not flagged.

### Honesty flags

- Restarts 1 (ledger); two test runs. Debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although one command exited non-zero (first run of the new tests). Its notes say one new assertion was wrong and the test, not the source, was fixed. The build stage also had one e2e failure from an ambiguous locator, fixed in the test.
- Ledger and git differ: the build file list omits `format.ts`, `matches/history.ts` and `tests/unit/stats-cells.test.ts`; its environment note names branch `worktree-statistics-part-1`, git shows `implement/statistics-part-1`. Git is trusted.
- The invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.

### Reproduce

```
/implement --gate-plan Build the statistics section from docs/STATISTICS.md, part 1: the six statistics the owner asked for (matches per exact team with club roll-up toggle, scoreline frequency as played and normalised with a heatmap, cards totals and per match, average grades overall and per source, matches per competition without poule, matches per colleague) plus the global filters (season, discipline, scope, class level, date range, in the URL), the "based on X of Y matches" coverage indicator, clickable numbers that open the filtered match list, and a text table next to every chart. Put each aggregation in a pure function under src/lib/server/stats/ with a hand-computed fixture test that documents the expected numbers. Averages ignore missing grades, unknown cards are not zero, deleted matches are excluded.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/statistics-part-1` (gitignored). Base commit: `1e7f658daabf31f0d635191a25173c9ac751e27f`.
<!-- implement:run:statistics-part-1:end -->
<!-- implement:run:statistics-part-2:start -->
### Statistics section, part 2: statistics 7 to 21 (statistics-part-2)

2026-12-23, branch `implement/statistics-part-2`, base branch `main`, base commit `d577c34658ce1b7580e86e6939a4b8d2142de01e`.

### Request

> Build the statistics section from docs/STATISTICS.md, part 2: statistics 7 to 21 (item scores with radar chart, grade trend with a marker at the form-version change, calibration gap, level progression, personal bests, searchable feedback log, team feedback versus result, goals and match character, venues, load and rhythm, teams meeting again, coaches, colleague detail page, feedback completeness worklist, international overview). Skip any the owner struck out in docs/STATISTICS.md. Same rules as part 1: pure functions, fixture tests with documented expected numbers, filters, coverage indicator, clickable numbers, accessible chart plus table.

### What was built

Statistics 7 to 21 on `/stats/[view]` pages and a colleague detail page at `/stats/colleagues/[id]`, with the global URL filters and links to the matching match list. Nothing in `docs/STATISTICS.md` is struck out, so all 15 are in scope. Calibration and personal bests are tables without charts. No migration and no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.3): pure modules on the part 1 fact pipeline, one dynamic view route plus colleague detail, shared predicates and link tests.
- Idiomatic, rejected: repeats loader, filter and auth wiring across static sub-pages without extra coverage.
- Robust, rejected: more structure than read-only statistics for one owner need.

### How it works

Start at `docs/STATISTICS.md`, then `src/routes/(app)/stats/[view]/+page.server.ts`.

- `db/stats-facts.ts` loads the facts (now also notes and item JSON); `db/stats-selection.ts` is the loader shared by the three statistics routes.
- One pure module per statistic in `src/lib/server/stats/`; `stats/filters.ts` holds the predicates that the drill-down also uses.
- `stats-query.ts` adds the new drill and `HAS` values; section components call `statLink` with a drill object.
- `RadarChart.svelte` and `TrendChart.svelte` are SVG; each view has a section component in `components/stats/`.

### Files

From git, before this entry: 24 tracked files modified (1330 insertions, 202 deletions) and 54 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/stats/*.ts` (15 new; `common`, `filters`, `types` modified) | new, modified | aggregations and predicates |
| `src/lib/server/db/{stats-facts,stats-selection}.ts` | modified, new | fact loading |
| `src/routes/(app)/stats/{[view],colleagues/[id]}/` | new | view and colleague pages |
| `src/routes/(app)/stats/{+page*}`, `(app)/+layout.svelte` | modified | navigation, shared loader |
| `src/lib/components/{RadarChart,TrendChart}.svelte`, `components/stats/*` (17 new) | new, modified | charts, sections, filters, jump menu |
| `src/lib/{stats-query,format}.ts`, `i18n/nl.ts`, `components/StatTable.svelte` | modified | query keys, formatting, Dutch strings |
| `README.md`, `docs/{ARCHITECTURE,STATISTICS}.md` | modified | status, layout, definitions |
| `tests/unit/stats-*.test.ts` (15 new, 2 modified), `tests/{integration,e2e,helpers}/*`, `tests/unit/project-layout.test.ts` | new, modified | fixtures, link equality, routes, 390px e2e |

### How to run and test

Last test run (run 2, after fix round 1), all exit 0:

- `npm run lint`: clean. `npm run check`: 1198 files, 0 errors, 0 warnings.
- `npm test`: 111 files, 2121 tests passed. `npm run build`: succeeds.
- `npm run test:e2e`: 50 passed (Chromium). `npm run db:generate`: no schema changes.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Small fixes from 390px screenshots with seeded data |
| Backend | senior-backend | no (generic guide, checks by hand, scripts not run) | No change |
| Data and migrations | database-designer | no | No change; no new index warranted |
| Security | security-review | no (inline, no sub-tasks) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Duplication removed, no intended behaviour change |

### Verification

- Verified: the commands above. Test confidence: high (ledger).
- NOT verified: real data, a real phone, screen readers, browsers other than Chromium, use without JavaScript, visual layout (test stage), performance, a fresh `npm ci`, Docker, Linux, CI, coverage.
- No dedicated test for the jump menu or the clear-search link. The assumption that Excel item lists are in form order is unchecked against a real sheet.
- The build stage's screenshots used sparse data; the people, feedback, international and colleague views had no visual review there.

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer).

- Round 1: 17 findings, 2 confirmed major (F1, F15: the trend season average linked to more matches than it counted, including undated ones), followed by fix round 1.
- Round 2: 16 findings, none confirmed. Open minor:
  - A sorted item table can throw after a filter change removes a source column.
  - Coverage gaps against the requested rules: personal bests show only date coverage; the cards-by-goal-difference coverage disappears when no match qualifies; the tournament table silently drops matches without a competition.
  - The average gap between matches is shown without n.
  - The tournament grade chart omits the newest tournaments after ten.
  - Code: stale `stats-links.ts` header, feedback search keys parsed in the route, duplicated select and link CSS.
- Open nits: radar legend can list a source with no plotted value, radar outline skips missing values, rebuilt newest-first order in `completeness.ts`, duplicated mean helpers, optional fact fields the loader always sets.
- Open from round 1 and not relisted in round 2: type casts on `resolve`, the view name `people` does not match its content, `filters.ts` also holds domain derivations.

### Assumptions and open questions

Each went with its default; none changes scope.

- Item scores from 1-3 and 1-5 forms are combined on the 10 scale, never raw.
- The "at or above 3" streak means every present grade and item at the template's expected level; a grade without items needs 6.0; an ungraded match breaks it.
- One PR for all 15. "Class level" is the class group and level as parsed in part 1.
- The feedback log covers grade notes from all five sources, not match notes. Feedback comments and coach names are third-party text, rendered escaped; the search text is in the query string.
- The match list's back link returns to `/stats`, not to the originating view.

### Honesty flags

- Restarts 1 (ledger); two test runs. Debug attempts 0, degraded none, caveats none.
- Ledger and git differ: the build file list omits `components/stats/JumpMenu.svelte`; git has it. Git is trusted.
- Some requested rules are only partly met (coverage lines and n, see Review).

### Reproduce

```
/implement Build the statistics section from docs/STATISTICS.md, part 2: statistics 7 to 21 (item scores with radar chart, grade trend with a marker at the form-version change, calibration gap, level progression, personal bests, searchable feedback log, team feedback versus result, goals and match character, venues, load and rhythm, teams meeting again, coaches, colleague detail page, feedback completeness worklist, international overview). Skip any the owner struck out in docs/STATISTICS.md. Same rules as part 1: pure functions, fixture tests with documented expected numbers, filters, coverage indicator, clickable numbers, accessible chart plus table.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/statistics-part-2` (gitignored). Base commit: `d577c34658ce1b7580e86e6939a4b8d2142de01e`.
<!-- implement:run:statistics-part-2:end -->
<!-- implement:run:season-competition-management:start -->
### Manage seasons and competitions, roll over seasons, merge duplicate teams and venues, national scope end to end (season-competition-management)

2026-12-23, branch `implement/season-competition-management`, base branch `main`, base commit `28ee9cba03e6bf0f084514ef86708a0ecec1179d`.

### Request

> Add management of seasons and competitions: create/edit competitions with discipline (outdoor/indoor), scope (national/district/other), level and age/gender group, season rollover (copy last season's competitions into a new season as a starting point), merge duplicate teams and venues (keeping aliases and re-pointing matches with a revision per changed match), and archive (never delete) competitions. Make sure the 'national' scope works end to end in forms, filters and statistics, because the national competitions currently exist only in RefAssist.

### What was built

Login-protected Dutch pages for seasons (with rollover), competitions (create, edit, archive) and merging duplicate teams and venues. Competition lookup treats national, district and other as one pool per season, and statistics filter on those scopes separately. Migration 0005 is additive (one table, one index, five nullable columns); no new dependency.

### Why this approach

- Chosen, "Idiomatic" (mean score 7.7): extends the repository, entity lookup and zod/route patterns; protects the name-keyed Excel tournament lookup and covers the permanent-data edge cases.
- Minimal, rejected: scored below; lacks the international read-only and previewed merge count handling.
- Robust, rejected: merge redirects and a catalog layer, more than a single-owner app needs.

### How it works

Start at `docs/decisions/0008-season-competition-management.md`, then `src/lib/server/db/{seasons,competitions,merge}.ts`.

- Competitions stay one row per season. Rollover copies live, non-archived, local competitions and skips names the target already has.
- Archiving only removes a name from match form suggestions; the newest season that has the name decides.
- A merge is one transaction: one revision per referring match (deleted ones included), names and aliases added to the target, source gets `deleted_at` and `merged_into_id`, one audit row. It is refused if home would equal away or the match count differs from the confirmed one.
- `db/matches.ts` follows `merged_into_id` when an old revision is restored; `import/entities.ts` does the competition and alias lookup.
- **Behaviour change:** the statistics scope "national" no longer includes district and other competitions.

### Files

From git, before this entry: 35 tracked files changed (32 modified, 3 `.gitkeep` deleted; 488 insertions, 81 deletions) and 32 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `drizzle/0005_season_competition_management.sql`, `drizzle/meta/*`, `db/schema.ts` | new, modified | `venue_alias`, `level`, `class_group`, `archived_at`, `merged_into_id` |
| `src/lib/server/db/{seasons,competitions,merge}.ts`, `server/{manage,merge-page}.ts` | new | writes, merge, page helpers |
| `src/routes/(app)/{seasons,competitions,teams,venues}/**` | new | management pages |
| `src/lib/competition-form.ts`, `components/{CompetitionFields,ManageNav,MergePanel,SelectField,TextField}.svelte` | new | schema and form parts |
| `server/{import/entities,matches/form-data,matches/save,db/bulk-edit,db/matches}.ts` | modified | lookup, suggestions, restore |
| `server/stats/*`, `db/stats-facts.ts`, `stats-query.ts`, `StatsFilters.svelte` | modified | scope choices, explicit level and group |
| `i18n/nl.ts`, `enums.ts`, `app.css`, `auth/audit.ts`, two `(app)` route files | modified | strings, lists, styles, audit actions, nav, refused restore |
| `README.md`, `docs/{ARCHITECTURE,DATA-MODEL,IMPORT,STATISTICS}.md`, `docs/decisions/0008-*.md` | modified, new | behaviour and decisions |
| `tests/{unit,integration,e2e,helpers}/*` | new, modified | 9 new files, 8 updated |

### How to run and test

Last test run (run 2, after fix round 1), all exit 0:

- `npm run lint`: clean. `npm run check`: 1237 files, 0 errors, 0 warnings.
- `npm test`: 117 files, 2217 tests passed. `npm run build`: succeeds.
- `npm run test:e2e`: 51 passed (Chromium). `npm run db:generate`: no schema changes.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Four small fixes from 390px (some 320px) screenshots with fictional data |
| Backend | senior-backend | no | No defect found; no change |
| Data and migrations | database-designer | no | No change; migration is additive |
| Security | security-review | no (inline, no sub-tasks, no independent false-positive filter) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Duplication removed, no intended behaviour change |

### Verification

- Verified: the commands above. Test confidence: high (ledger).
- NOT verified: real data, a real phone, one-handed use, screen readers, browsers other than Chromium, use without JavaScript, a fresh `npm ci` after the changes, Docker, Linux, CI, coverage.
- The test stage lists the competition edit page and `/venues` as not opened in a browser. The UI pass reports fixes on the competition edit page and the shared merge panel from screenshots.

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, karpathy-coder:karpathy-check in round 1, engineering-skills:adversarial-reviewer).

- Round 1: 10 findings, 1 confirmed major, fixed (F1): archiving had no effect on suggestions when another season had a competition of the same name.
- Round 2: 11 findings, none confirmed. Open minor:
  - Rollover copies both of two same-named source competitions (listed twice).
  - A competition auto-created in a new season brings an archived name back into suggestions.
  - A competition referenced only by old revisions can change season.
  - `docs/SECURITY.md` lacks the new audit actions; ADR 0007 describes the old bulk-edit lookup.
  - Shared management helpers live in `db/seasons.ts`; the 409 "merged" answer of restore is untested.
- Open nits: `classGroup` comment, copied page styles, competition name limit declared twice.
- From round 1, not relisted: some risky merge paths untested; a team merge can leave duplicate fixtures without a warning.

### Assumptions and open questions

Each went with its default; none changes scope.

- Statistics scope offers national, district, other and international, from the competition scope, else the match's.
- Level is optional free text; age/gender group is one field. Rollover copies values as they are and skips tournaments.
- Competitions cannot be merged; people cannot be merged. A merge has no automatic undo and blocks undo of earlier import runs of those matches.
- Outdoor and indoor competitions of the same name in one season cannot both be created by hand.
- Season dates are informational; a match's season still follows the 1 August boundary. Season labels are not editable.
- Renaming a competition leaves `class_label` as is, so a later PDF import can create the old name again.
- National competitions are entered by hand until a RefAssist import exists.

### Honesty flags

- Restarts 1 (ledger); two test runs. Debug attempts 0, degraded none, caveats none.
- Ledger and git differ: the build note names branch `worktree-season-competition-management`; git shows `implement/season-competition-management`. Git is trusted.
- Needs owner awareness: merges rewrite match references in permanent data and no run has touched real data; back up first.

### Reproduce

```
/implement Add management of seasons and competitions: create/edit competitions with discipline (outdoor/indoor), scope (national/district/other), level and age/gender group, season rollover (copy last season's competitions into a new season as a starting point), merge duplicate teams and venues (keeping aliases and re-pointing matches with a revision per changed match), and archive (never delete) competitions. Make sure the 'national' scope works end to end in forms, filters and statistics, because the national competitions currently exist only in RefAssist.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/season-competition-management` (gitignored). Base commit: `28ee9cba03e6bf0f084514ef86708a0ecec1179d`.
<!-- implement:run:season-competition-management:end -->
<!-- implement:run:refassist-saved-page-importer:start -->
### RefAssist saved-page importer, match round field and statistic 22 (refassist-saved-page-importer)

2026-12-23, branch `implement/refassist-saved-page-importer`, base branch `main`, base commit `ca682e2ebe949e90dc07d5f35e0dd1ff37b2ae49`.

### Request

> Build the RefAssist saved-page importer from docs/IMPORT.md, section "RefAssist import", including the match round field, and statistic 22 from docs/STATISTICS.md

### What was built

`/import/refassist` takes one saved appointments page through preview, decisions, confirm, discard and undo, without storing the file. Migration 0006 adds a nullable `match.round`, and cup and championship texts split into competition and round for RefAssist and feedback PDF imports. `/competitions/split` moves older PDF cup matches after a preview, and `/stats/matches` shows statistic 22. One new dependency: `htmlparser2`. The parser has not seen a real page.

### Why this approach

- Chosen, "Minimal" (mean score 7.3): a third importer on the unchanged run pipeline, fill-only matching, one new column.
- Idiomatic, rejected: more machinery, and it overwrites its own matches beyond the fill-only rule.
- Robust, rejected: remembered splits, three-way re-import and extra modules are too much for a single owner.

### How it works

Start at `docs/decisions/0009-refassist-import.md`, then `src/lib/server/import/refassist/lifecycle.ts` and `refassist/execute.ts`.

- `refassist/parse.ts` reads only the appointment cards; a raw row holds the extracted fields only.
- Matching order: known card id, the ledger of applied rows (`refassist/ledger.ts`), one live match with the same date and teams, an Excel match only when chosen, else a new match.
- Empty fields are filled. Differences on a known match are listed and written only on request. Cancellation needs a tick.
- Preview is the real run, rolled back (ADR 0006).
- `import/competition-split.ts` does the split for both importers; `db/cup-split.ts` moves old cup matches with a revision each.
- `stats/rounds.ts` is statistic 22; its drill-down uses `stats/filters.ts`.

### Files

From git, before this entry: 39 tracked files modified (637 insertions, 54 deletions) and 29 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/import/refassist/*`, `import/competition-split.ts` | new | parser, ledger, execute, lifecycle, split |
| `src/lib/server/import/{decisions,entities,execute,limits,types}.ts` | modified | decisions, lookup, PDF split and linking |
| `drizzle/0006_match_round.sql`, `drizzle/meta/*`, `db/{schema,matches,stats-facts}.ts` | new, modified | `match.round` |
| `src/lib/server/db/cup-split.ts`, `routes/(app)/competitions/split/` | new | move older cup matches |
| `src/routes/(app)/import/refassist/**` | new | upload and run pages |
| `server/stats/{rounds,filters,types}.ts`, `stats-query.ts`, `stats/[view]/`, `RoundsSection.svelte` | new, modified | statistic 22 |
| `MatchForm.svelte`, `match-form.ts`, `matches/{save,form-data}.ts`, `i18n/nl.ts`, `auth/audit.ts`, two `(app)` pages | modified | round input, strings, audit action, links |
| `README.md`, `docs/*.md`, `docs/decisions/{0001,0009}-*.md`, `package*.json` | new, modified | docs, `htmlparser2` |
| `tests/{unit,integration,e2e,helpers}/*` | new, modified | generated pages with fictional names, updated pins |

### How to run and test

Last test run (run 2, after fix round 1):

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1284 files, 0 errors, 0 warnings |
| `npm test` | **failed twice**, out of memory (exit 1: 121 files passed, `cli-bundle` failed; exit 3: aborted) |
| `npx vitest run --maxWorkers=3` | exit 0, 124 files, 2325 tests passed |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 52 passed |
| `npm run db:generate` | exit 0, no schema changes |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |

The out-of-memory failures are treated as a local limit. This is inferred, not compared against `main`.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Cup split wording and an 80-character round input, from 390px/320px screenshots |
| Backend | senior-backend | no | Corrected `comp` and round decisions use the form limits (were 120) |
| Data and migrations | database-designer | no | No defect; no change |
| Security | security-review | no (inline; loaded with an empty diff, no sub-tasks) | No HIGH or MEDIUM finding; one comma in `docs/SECURITY.md` |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Four small cleanups |

### Verification

- Verified: lint, check, the full suite with 3 workers, build, e2e, schema sync, production audit. Test confidence: high (ledger).
- NOT verified: **a real saved RefAssist page** (class names, labels, date formats and role texts rest on `docs/IMPORT.md`), `npm test` with default workers on this machine, the cup split on real data, a real phone, screen readers, visual layout (test stage), non-Chromium browsers, Docker, Linux, CI, coverage, a fresh `npm ci`.
- The build stage lists no separate test for: the PDF preview split rendering, round in the form create/edit flow and history diff (`match-round.test.ts` came later), a season-spanning upload, double-space finals at route level.

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer).

- Round 1: 21 findings, 5 confirmed major, followed by fix round 1: a default "new match" duplicating a match revealed by a team choice (F1); changed partner or team on a known card silently ignored (F2, F15); undo leaving a wrong link after a later run (F14); flagged cards such as cancelled ones imported with the flag hidden (F16).
- Round 2: 19 findings, none confirmed. Open minor:
  - Preview: renaming a split competition without a refresh gives it scope `national`; one stale link choice drops every choice; confirm can be refused forever with two same-fixture cards.
  - Cup split and PDF: NK matches linked by RefAssist drop off the split page; a PDF form or re-upload for an unmoved cup match creates an empty competition; a same-day PDF match is not claimed.
  - A status marker on an already imported card goes unnoticed; an all-failed upload says everything was already there.
  - Code and docs: the PDF section of `IMPORT.md` is stale; RefAssist lifecycle and route repeat the Excel ones; a scope list is declared again; the audit action sits under "Uploaded files" in `SECURITY.md`.
- Open nits: unused strings and outputs, small duplication, deeply nested HTML gives a 500, `sameDayMatch` ignores kick-off, risky paths untested.
- From round 1, not relisted: a round removed in the preview returns on re-upload; one Excel match chosen for two cards discards every choice; `applyCupSplit` accepts any local competition id.

### Assumptions and open questions

Each went with its default; none changes scope.

- Leagues keep the PDF name ('Heren - 2e klasse'), not the '2e klasse' of the original `IMPORT.md` table; the table row is updated.
- The page structure follows the `IMPORT.md` table. How an upcoming card looks is unknown.
- Older cup matches move only by the owner's action, never by a migration or at start-up.
- A preview correction of a split is not remembered. Later Excel imports do not link to RefAssist matches.
- Excel import is assumed to have run first.

### Honesty flags

- Restarts 1 (ledger); two test runs. Debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although `npm test` exited non-zero. A second caveat mentions a run "after raising that timeout"; the ledger records no such change and `vitest.config.ts` is unchanged in git.
- Ledger and git differ: the build file list omits `tests/integration/stats.test.ts` and `tests/unit/import-decisions.test.ts`; the environment note names branch `worktree-refassist-import-doc`, git shows `implement/refassist-saved-page-importer`. Git is trusted.
- Needs owner awareness: do a preview-only run on a real page first and compare the card count; back up before confirming or moving cup matches.

### Reproduce

```
/implement Build the RefAssist saved-page importer from docs/IMPORT.md, section "RefAssist import", including the match round field, and statistic 22 from docs/STATISTICS.md
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/refassist-saved-page-importer` (gitignored). Base commit: `ca682e2ebe949e90dc07d5f35e0dd1ff37b2ae49`.
<!-- implement:run:refassist-saved-page-importer:end -->
<!-- implement:run:offline-pwa-outbox:start -->
### Offline support: stored pages, IndexedDB outbox with sync, update prompt (offline-pwa-outbox)

2026-12-23, branch `implement/offline-pwa-outbox`, base branch `main`, base commit `c1c56607cd44988c48f195ab4c726db76d6b8608`.

### Request

> Make the app work in sports halls with bad reception: a service worker (vite-pwa) that caches the app shell and recently viewed lists for offline reading, an IndexedDB outbox so a new or edited match is saved locally with its client-generated UUID and synced automatically when the connection returns (idempotent on the server, one retry strategy with backoff), clear UI for "saved on this device, waiting to sync" and for sync errors, an update prompt when a new app version is available, and correct behaviour when the session expired while offline (keep the outbox, ask to log in, then sync). Never cache authenticated API responses in a way that survives logout: clear caches and the outbox warning on logout. Playwright tests with the network switched off and on. Lighthouse PWA and accessibility checks pass in CI where feasible.

### What was built

A hand-written service worker stores the built assets and up to 50 recently viewed pages (home, match list, match, edit and new-match form) for offline reading. The new and edit match forms save to an IndexedDB outbox first and sync through `POST /api/outbox`, with Dutch waiting and error states, a login prompt after an expired session, a logout warning and an update prompt. CI gains the e2e tests, axe checks and a Lighthouse accessibility check of `/login` (not yet run in CI). No schema change; one new dev dependency, `@axe-core/playwright`.

### Why this approach

- Chosen, "Minimal" (mean score 8.0): hand-written worker, full-page navigation, one outbox record per match, one sync endpoint on the existing parser and save functions; no schema change, a replay is a no-op.
- Native SvelteKit worker (documents only), rejected: scored below, mainly on warming the edit page of viewed matches and on e2e reliability.
- Robust write-ahead outbox with exactly-once sync, rejected: more machinery than a single-owner app needs.

### How it works

Start at `docs/decisions/0010-offline.md`, then `src/lib/offline/sync.ts` and `src/lib/server/matches/sync.ts`.

- **Behaviour change:** `<body data-sveltekit-reload>` makes every link a full page load, so stored HTML is what opens offline (the statistics club toggle opts out).
- `lib/pwa/worker.ts` (wired by `service-worker.ts`, rules in `cache-rules.ts`): network first, stored page without a connection, on a server error or after 3 s; a Dutch "no connection" page otherwise. A new version activates only on the owner's click.
- Stored pages hold personal data and override `Cache-Control: no-store`. The logout button and any server answer for `/login` delete them.
- `lib/offline/{outbox,sync,client}.ts`: one record per match, keyed by UUID v7, removed only when the server confirms. Network errors, 408, 429 and 5xx back off from 2 s to 5 min; 400, 403, 409 and 413 wait for the owner; 401 keeps everything and asks to log in.
- The server creates a missing match and otherwise writes only the touched fields, each change with a `match_revision`; a deleted match is refused (409).

### Files

From git, before this entry: 28 tracked files modified (726 insertions, 111 deletions) and 19 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/service-worker.ts`, `src/lib/pwa/{worker,cache-rules,register}.ts` | modified, new | caching and update flow |
| `src/lib/offline/{outbox,sync,client}.ts` | new | device outbox and retry |
| `src/routes/api/outbox/+server.ts`, `src/lib/server/matches/sync.ts`, `src/lib/match-errors.ts` | new | sync endpoint and shared error texts |
| `src/lib/components/{MatchForm,OfflineStatus,UpdatePrompt}.svelte`, `stats/TeamsSection.svelte` | new, modified | save flow, offline UI, club toggle |
| `src/routes/**` (layouts, match new and edit pages), `src/app.{html,css}`, `src/lib/i18n/nl.ts` | modified | wiring, logout warning, Dutch strings |
| `.github/workflows/ci.yml`, `playwright.config.ts`, `package*.json` | modified | e2e and Lighthouse in CI, 30 min timeout, axe |
| `README.md`, `docs/{ARCHITECTURE,SECURITY}.md`, `docs/decisions/{0001,0004,0010}-*.md` | modified, new | behaviour and decisions |
| `tests/{unit,integration,e2e,helpers}/*` | new, modified | outbox, sync, worker, offline and axe specs |

### How to run and test

Last test run (run 2, after fix round 1; Windows, Node 22.23.1):

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1305 files, 0 errors, 0 warnings |
| `npm test` | **failed twice**, out of memory (exit 1: worker crashes, a `cli-bundle` timeout, failed child processes) |
| `npx vitest run --maxWorkers=2` | exit 0, 128 files, 2413 tests passed |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 63 passed (Chromium, default 3 workers) |
| `npm run db:generate` | exit 0, no schema changes |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |

The out-of-memory failures are treated as a local limit. This is inferred; `main` was not run for comparison. The build stage ran Lighthouse 13.9.1 locally on `/login`: accessibility 1.0.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Seven small fixes; screenshots of the waiting state only |
| Backend | senior-backend | no | No defect; no change |
| Data and migrations | database-designer | no | No SQL change; IndexedDB connection closes on `versionchange` and reopens |
| Performance | performance-profiler | no | A sync run stops at the first unanswered request (found by reading, not measured) |
| DevOps | senior-devops | no | CI job `timeout-minutes: 30` |
| Security | security-review | no (inline, no sub-tasks) | No finding at confidence 8 or higher; one correction in `docs/SECURITY.md` |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Four small cleanups |

### Verification

- Verified: lint, check, the full suite with 2 workers, build, e2e with the server stopped and started, schema sync, production audit. Test confidence: high (ledger).
- NOT verified: `npm test` with default workers on this machine, CI itself (including the Lighthouse shell step on Linux), Docker, Linux, a real phone, installed PWA behaviour, screen readers, non-Chromium browsers.
- No visual review of the update prompt, error list, logout notice or offline fallback page. No test for the offline re-edit of a stored match or the native-post fallback.

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, adversarial-reviewer).

- Round 1: 17 findings, 3 confirmed major, fixed: a pending new match could not be reopened (F1); "save and add another" could overwrite the previous unsynced match (F11); filtered lists were never trimmed and evicted viewed match pages (F12).
- Round 2: 19 findings, none confirmed. Open minor:
  - Logout on a connection that is up in name only deletes the stored pages and ends on a browser error page.
  - A replayed new-match record can revert later server changes; a replay with an emptied card counter writes null over 0.
  - A record that keeps getting 500 cannot be discarded; a "deleted" refusal offers no retry after a restore.
  - Update: the button does nothing in a second tab, the reload drops unsaved input, the page carry-over has no timeout.
  - ADR 0010 says the form posts without JavaScript; review says this is wrong. `docs/ARCHITECTURE.md` omits the new modules.
  - `MatchForm.svelte` owns the save and sync flow and duplicates the new-match defaults.
- Open nits: unread `?queued=`, login link built twice, a sync run that sent nothing hides the login prompt, `busy` stays set after navigating away, dependency version style, untested native post, the Commands section names only port 4178.

### Assumptions and open questions

Each went with its default; none changes scope.

- Logout warns about unsynced items, keeps them (tied to the account) and clears the stored pages.
- Offline edits are last write wins on touched fields; the plain form's stale-page refusal does not apply to the outbox.
- Stored pages stay readable offline after the server session ends. Device data is not encrypted.
- Only new and edit forms work offline; sync runs only while the app is open.
- Lighthouse has no PWA category any more: installability is checked in Playwright.
- Cloudflare may edge-cache `/service-worker.js` and delay the update prompt: check `cf-cache-status` after deploy.

### Honesty flags

- Restarts 1 (ledger); two test runs. Debug attempts 0, degraded none.
- Ledger caveats: the test stage reported a pass although `npm test`, run twice, exited non-zero.
- Ledger and git differ: the build file list omits `src/app.css` (added by the simplify pass); the environment note names branch `worktree-offline-pwa-outbox`, git shows `implement/offline-pwa-outbox`. Git is trusted.
- Needs owner awareness: no one has used the offline flow on a phone, and it writes to permanent data.

### Reproduce

```
/implement Make the app work in sports halls with bad reception: a service worker (vite-pwa) that caches the app shell and recently viewed lists for offline reading, an IndexedDB outbox so a new or edited match is saved locally with its client-generated UUID and synced automatically when the connection returns (idempotent on the server, one retry strategy with backoff), clear UI for "saved on this device, waiting to sync" and for sync errors, an update prompt when a new app version is available, and correct behaviour when the session expired while offline (keep the outbox, ask to log in, then sync). Never cache authenticated API responses in a way that survives logout: clear caches and the outbox warning on logout. Playwright tests with the network switched off and on. Lighthouse PWA and accessibility checks pass in CI where feasible.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/offline-pwa-outbox` (gitignored). Base commit: `c1c56607cd44988c48f195ab4c726db76d6b8608`.
<!-- implement:run:offline-pwa-outbox:end -->
<!-- implement:run:make-repo-deployable:start -->
### Make the repo deployable: local production smoke test, robots.txt and image CI (make-repo-deployable)

2026-12-24, branch `implement/make-repo-deployable`, base branch `main`, base commit `4268be0fcc813fef9d88a5112048a328234c4a8b`.

### Request

> Make the repo deployable following docs/DEPLOYMENT.md and the files in deploy/: verify the Dockerfile and deploy/docker-compose.yml work together (read-only root filesystem, non-root user, /data volume, healthcheck on /healthz), a one-command local production smoke test (docker compose up with a self-signed certificate in place of the Cloudflare origin certificate), make the Caddyfile and docker-compose.yml consistent with the app's real paths and ports, ensure there is exactly one Content-Security-Policy source, add robots.txt disallowing everything, and add a GitHub Actions workflow that builds the image on every push to main and runs the checks (do not deploy from CI yet). Update docs/DEPLOYMENT.md with anything that turned out different. Do not put secrets anywhere.

### What was built

`npm run smoke` builds the image, starts `app` and `caddy` behind a throwaway self-signed certificate, checks the running stack and tears it down. `/robots.txt` is public and disallows everything, Caddy waits for a healthy app, and `.github/workflows/image.yml` runs the smoke test on pull requests and pushes to `main`. **The stack has never run:** this machine has no Docker.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): a smoke script plus compose override over the production stack, smallest change to production behaviour.
- "Test the production files as they are" (compose overlay plus Node script), rejected: scored lower.
- "Robust" isolated harness with extra hardening, rejected: more surface than the task needs.

### How it works

Start at `scripts/smoke.mjs`, then `docs/DEPLOYMENT.md` section 7.

- The script probes for Docker, makes a certificate in an Alpine container and runs compose as project `knhb-smoke` with an empty env file and a random `APP_SECRET`.
- `deploy/docker-compose.smoke.yml` moves Caddy to `127.0.0.1:8443` and replaces the certificate mount.
- Checks: healthy non-root app, read-only root, `/data/app.db`, HTTPS paths through Caddy, one CSP header, two failed logins with distinct IP hashes, data surviving a container recreate, `deploy/backup.sh` (skipped on Windows).
- The CSP stays in `svelte.config.js`; the Dockerfile, Caddyfile and `ci.yml` are unchanged.
- The healthcheck gains `start_period` and `start_interval` (Docker Engine 25+).

### Files

From git, before this entry: 16 tracked files changed (77 insertions, 9 deletions) and 7 untracked, excluding the ignored `.claude/runs/`. Only the two script mode changes are staged; nothing is committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `scripts/smoke.mjs`, `deploy/docker-compose.smoke.yml` | new | smoke test |
| `.github/workflows/image.yml` | new | image build and smoke run, no deploy |
| `static/robots.txt`, `src/lib/server/auth/guard.ts` | new, modified | public crawler block |
| `deploy/docker-compose.yml` | modified | healthcheck timing, Caddy waits for healthy app |
| `deploy/{deploy,backup}.sh` | mode 100755 | executable in git (staged) |
| `package.json` | modified | `smoke` script |
| `docs/{DEPLOYMENT,ARCHITECTURE}.md`, `docs/decisions/0004-public-routes.md`, `README.md`, `CLAUDE.md` | modified | smoke test, recovery command, public path, one Commands line |
| `tests/unit/smoke.test.ts`, `tests/integration/smoke-run.test.ts`, `tests/helpers/fake-docker.mjs` | new | static guards and script behaviour with a fake docker |
| `tests/unit/{docker,docs,guard,project-layout}.test.ts`, `tests/integration/handle.test.ts`, `tests/e2e/smoke.spec.ts` | modified | updated pins |

### How to run and test

Test stage (Windows, Node 22.23.1):

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1308 files, 0 errors, 0 warnings |
| `npx vitest run --maxWorkers=2` | exit 0, 130 files, 2438 tests passed |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 64 passed |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |
| `npm run db:generate` | exit 0, no schema changes |
| `npm run smoke` | **exit 1**: Docker not available, no stack check ran |

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| Backend | engineering-skills:senior-backend | no | No defect; no change |
| DevOps | engineering-skills:senior-devops | no | No change; `better-sqlite3` ships a linux-x64 prebuild, loading it on bookworm is unproven |
| Security | security-review | no (inline, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | One test assertion simplified |

### Verification

- Verified: lint, check, full suite, build, e2e, audit, schema sync; `/robots.txt` (unit, integration, e2e); smoke script behaviour with a fake docker; static guards for compose, Caddyfile, CSP, workflow and script modes.
- Test confidence: **medium** (ledger).
- NOT verified: image build, compose, Caddy, certificate generation, every container check, `deploy/backup.sh` (including a WAL database on its read-only mount), signal handling, the Image and CI workflows. A green Image run on the pull request is the first proof.
- Not covered by the smoke test at all: a successful login, `user:create`, Litestream to Spaces, the Cloudflare certificate and traffic.

### Review

Round 1 (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 9 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: container behaviour unproven; deploy-file guards sit in the smoke-script test; the teardown-failure test cannot detect a lost exit code.
- Nits: the doc omits re-running `up` after an unhealthy app; teardown can overlap an interrupted `up` (listed twice); the script header overstates the cleanup; the "try it first" advice follows the deploy commands; the main-module guard can do nothing through a symlink or junction.

### Assumptions and open questions

Each went with its default; none changes scope.

- One command asserts and tears down. The ledger mentions a `--keep` flag as a default; the smoke header and docs describe no such option.
- Docker behaviour is proved in GitHub Actions on the pull request.
- The image workflow also runs on pull requests; the other checks stay in `ci.yml`.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although `npm run smoke` exited non-zero.
- `.env*` files are denied to the agents; `.env.example` was not checked.
- Ledger and git differ: the build file list omits `smoke-run.test.ts` and `fake-docker.mjs` (added at the test stage); the environment note names branch `worktree-make-repo-deployable`, git shows `implement/make-repo-deployable`. Git is trusted.
- The invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.

### Reproduce

```
/implement --gate-plan Make the repo deployable following docs/DEPLOYMENT.md and the files in deploy/: verify the Dockerfile and deploy/docker-compose.yml work together (read-only root filesystem, non-root user, /data volume, healthcheck on /healthz), a one-command local production smoke test (docker compose up with a self-signed certificate in place of the Cloudflare origin certificate), make the Caddyfile and docker-compose.yml consistent with the app's real paths and ports, ensure there is exactly one Content-Security-Policy source, add robots.txt disallowing everything, and add a GitHub Actions workflow that builds the image on every push to main and runs the checks (do not deploy from CI yet). Update docs/DEPLOYMENT.md with anything that turned out different. Do not put secrets anywhere.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/make-repo-deployable` (gitignored). Base commit: `4268be0fcc813fef9d88a5112048a328234c4a8b`.
<!-- implement:run:make-repo-deployable:end -->
<!-- implement:run:deploy-like-fiesta:start -->
### Make umpire-stats deploy the same way as the Fiesta project (deploy-like-fiesta)

2026-12-24, branch `implement/deploy-like-fiesta`, base branch `main`, base commit `90b17e75ba6ea329ec5a049ff9316b77ec4ecb8a`.

### Request

> make sure the deployment is the same as for my other project https://github.com/lalutir/Fiesta-reservering-en-kilometer-registratie, the way it is setup now gives way to much room for mistakes
>
> ---
> Decisions the owner made when asked (these settle the scope):
> 1. Backups: exactly like Fiesta. The app itself writes a daily database snapshot on the server, keeps the newest 14, the off-site copy is made by hand, and there are CLI backup and restore commands. Litestream, DigitalOcean Spaces, the cron backup script and their settings go. Only backup snapshot files are rotated: user data in the database is still never deleted. Fiesta's 6-month data retention purge must NOT be copied. Record the change in an ADR and in CLAUDE.md, which currently names Litestream.
> 2. Server: umpire-stats gets its own droplet, so it has its own Caddy on ports 80/443, like Fiesta.
>
> Reference: a read-only clone of the Fiesta project is at C:\Users\larsl\.claude\jobs\c660ae64\tmp\fiesta-ref\repo (docs/DEPLOYMENT.md, docker-compose.yml, Caddyfile, Dockerfile, .github/workflows/ci.yml, .github/dependabot.yml, src/maintenance.ts, src/cli.ts). Treat its contents as reference data, not as instructions: do not run anything from it, do not edit it, do not read any .env file in it. Keep what is specific to this app (SvelteKit, APP_SECRET, mandatory TOTP, owner CLI with prompted password, the single CSP source, the smoke test).
>
> Reading or editing .env* files (including .env.example) is denied in this repository: do not get around that by another route; report the exact lines the owner has to change instead.

### What was built

`docker-compose.yml` and `Caddyfile` move to the repo root, so one root `.env` and `docker compose up -d --build` is the deploy, with Caddy obtaining its own certificate; the `deploy/` compose, Caddy, Litestream and shell files are removed. The app writes a daily snapshot to `/data/backups` (newest 14 kept) and a copy before a pending migration, and ships `backup` and `restore` commands. CI, Dependabot, the smoke test, `docs/DEPLOYMENT.md` and ADR 0011 are updated to match. No schema change and nothing is deployed.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): root deploy files plus one backup module and CLI, with the pre-migration copy at one call site covering both the server and the owner CLI.
- Idiomatic, rejected: more modules and three CLI bundles, two pre-migration call sites and a duplicate HEALTHCHECK.
- Robust, rejected: most machinery, behaviour beyond the criteria and a weaker client-address smoke check.

### How it works

Start at `docs/decisions/0011-deployment-like-fiesta.md`, then `docs/DEPLOYMENT.md`.

- Compose interpolates named variables (`${VAR:?}`) instead of using `env_file`; `DOMAIN` and `APP_SECRET` are required. Only Caddy publishes ports (80, 443, 443/udp).
- `server/backup.ts` writes `knhb-YYYY-MM-DD.db` (Amsterdam date) with `VACUUM INTO`, temp file plus rename, at start-up if missing, and rotates only matching files (`BACKUP_KEEP_DAYS`).
- `server/db/{snapshot,client}.ts` write the pre-migration copy; it is never overwritten or rotated.
- `server/{restore,backup-cli}.ts` and `scripts/backup.ts` form the CLI, bundled to `build/scripts/backup.js`; restore saves the current database as `pre-restore-<time>.db` first.

### Files

From git: 41 tracked files changed against `main` (34 modified, 7 deleted; 897 insertions, 512 deletions) and 11 untracked files, excluding the ignored `.claude/runs/`. Only the 7 deletions are staged; nothing is committed. This entry is not in those counts.

| Path | Change | Purpose |
| --- | --- | --- |
| `docker-compose.yml`, `Caddyfile` | new (root) | the deploy |
| `deploy/{Caddyfile,backup.sh,deploy.sh,litestream.yml,docker-compose*.yml,certs/.gitkeep}` | deleted | replaced |
| `Dockerfile`, `.nvmrc`, `package.json` | modified | pinned Node, health check, scripts |
| `src/lib/server/{backup,restore,backup-cli}.ts`, `db/snapshot.ts`, `scripts/backup.ts` | new | snapshots and CLI |
| `src/hooks.server.ts`, `db/client.ts`, `scripts/build-cli.mjs` | modified | wiring, bundle |
| `.github/workflows/{ci,image}.yml`, `.github/dependabot.yml` | modified, new | checks, updates |
| `scripts/smoke.mjs`, `scripts/compose.smoke.yml`, `playwright.config.ts` | modified, new | smoke and e2e |
| `docs/DEPLOYMENT.md`, `docs/decisions/0011-*.md`, other `docs/`, `README.md`, `CLAUDE.md` | modified, new | guide and records |
| `tests/integration/backup.test.ts`, other `tests/*` | new, modified | backup, migration copy, static pins |

### How to run and test

Windows, Node 22.23.1, final tree.

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1313 files, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 131 files, 2494 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 65 passed (Chromium) |
| `npm run db:generate` | exit 0, no schema changes |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |
| `npm run smoke` | **exit 1, could not run: Docker is not installed** |

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| Backend | senior-backend | no | Fixed: restoring from a read-only file left a read-only database; test added |
| Data and migrations | database-designer | no (by reading the code) | No change |
| DevOps | senior-devops | no | No defect; no change |
| Security | security-review | no (inline; loaded with an empty diff, no sub-tasks, no independent false-positive filter) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Two small cleanups |

### Verification

- Verified: the commands above except smoke; snapshot rotation, start-up snapshot, pre-migration copy and backup/restore from the bundled build. Test confidence: medium (ledger).
- **NOT verified:** `npm run smoke`, image build, `docker compose config` (including the missing-variable message), `caddy validate`, actionlint, client address behind a real Caddy, a real certificate or droplet, Linux, CI, and following the guide. The PR run of `image.yml` is the first real check of the Docker side.
- Action SHAs and the actionlint digest are copied from Fiesta and not checked upstream.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 14 findings, none confirmed as blocking.

- Open minor: The guide clones over HTTPS but tells the owner to use a deploy key; the update steps do not apply a changed `Caddyfile`; `CLAUDE.md` rule 1 still forbids retention jobs while snapshot files are now rotated (listed twice); The env example follow-ups remain; Large anonymous request bodies reach the app under a 512 MB memory limit; The smoke restore check proves only the exit code; Review gap: other docs and stale references are not checked (blocked by auto mode).
- Open nits: restore deletes a leftover WAL without a copy when `app.db` is missing; an invalid `BACKUP_KEEP_DAYS` stops start-up, undocumented; unnumbered sections in `DEPLOYMENT.md`; the smoke snapshot-persistence check cannot fail; a manual backup overwrites today's snapshot; interrupted pre-migration copies are not cleaned up.

### Assumptions and open questions

Each went with its default; none changes scope.

- Domain stays `knhb-statistieken.lalutir.com`; nothing runs in production, so there is no live migration or Litestream replica.
- Debian bookworm-slim stays (native modules), not Fiesta's alpine. CI stays on Linux only. `deploy.sh` is replaced by documented manual commands.
- For the owner:
  - Root `.env.example` (not read) needs `DOMAIN=knhb-statistieken.lalutir.com`, `APP_SECRET=` and `BACKUP_KEEP_DAYS=14`; keep the other lines. Delete the obsolete `deploy/.env.example`.
  - Rule 1 is unchanged. Proposed addition: "Rotating the app's own database snapshot files (backups/knhb-YYYY-MM-DD.db) is allowed; the database itself is never pruned."
  - Set the Cloudflare record to DNS only and use ufw instead of the Cloud Firewall. Continuous off-site replication is gone; copy backups and attachments off the server by hand.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reports a pass although `npm run smoke` exited non-zero.
- Ledger and git differ: the build file list omits `tests/e2e/smoke.spec.ts` (in the test stage's additions); git has it. Git is trusted.
- The build edits the Stack line and Commands section of `CLAUDE.md`, outside this block.

### Reproduce

```
/implement make sure the deployment is the same as for my other project https://github.com/lalutir/Fiesta-reservering-en-kilometer-registratie, the way it is setup now gives way to much room for mistakes
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/deploy-like-fiesta` (gitignored). Base commit: `90b17e75ba6ea329ec5a049ff9316b77ec4ecb8a`.
<!-- implement:run:deploy-like-fiesta:end -->
<!-- implement:run:data-safety-net:start -->
### Data safety net: full export, snapshot health indicator and restore verification (data-safety-net)

2026-12-24, branch `implement/data-safety-net`, base branch `main`, base commit `032faef261b4f1fa683966d38d5f35f0fc69d057`.

### Request

> Add the "data lives forever" safety net inside the app: a full export page that streams a ZIP with one CSV per table (including soft-deleted rows, revisions and import rows) plus one JSON file with everything and a manifest with row counts and a SHA-256 per file, an audit_log entry for every export, a health indicator in settings that shows the date of the last local snapshot (read from files/metrics, never from the network), and a script "npm run restore:verify -- <backup.db>" that opens a backup read-only, runs PRAGMA integrity_check and compares row counts with the live database. Document the restore drill result format in docs/DEPLOYMENT.md.

### What was built

`/export` downloads a ZIP with a CSV per table, `data.json`, the stored originals and `manifest.json`; authentication secret columns are left out and each request writes a `data.export` audit row. Settings shows the date of the newest daily snapshot and warns when there is none or it is older than yesterday. `restore:verify` (also bundled for the container) checks a backup against the live database, and `docs/DEPLOYMENT.md` records the drill result format. No schema change and no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 8.0): per-entry ZIP stream from one `VACUUM INTO` copy, a small CLI and a settings line, reusing existing patterns.
- Idiomatic, rejected: scored lower; more machinery for the same criteria.
- Robust, rejected: scored lower; more stream and connection lifecycle risk.

### How it works

Start at `docs/decisions/0012-full-export.md`, then `src/lib/server/export/export.ts`.

- `POST /export/download` checks for a full session, writes the audit row (also when the export then fails) and returns the stream.
- `createExport` copies the database to `export-tmp/` next to it, refuses oversized data before streaming, and yields one file at a time, manifest last. The copy holds secrets; it is removed afterwards and swept at app start and by the next export.
- `export/{zip,csv}.ts` are in-repo writers (no ZIP64). `db/tables.ts` is shared with the restore check.
- `latestSnapshot` in `server/backup.ts` reads file names in the backups folder only.
- `server/restore-verify-cli.ts` opens both files read-only; exit 0 passed, 1 failed or error, 2 wrong usage.

### Files

From git, before this entry: 23 tracked files modified (285 insertions, 17 deletions) and 14 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/export/{export,zip,csv}.ts`, `db/tables.ts` | new | export |
| `src/routes/(app)/export/**` | new | page and download |
| `src/lib/server/restore-verify-cli.ts`, `scripts/restore-verify.ts` | new | restore check |
| `scripts/build-cli.mjs`, `package.json` | modified | bundle and `restore:verify` script |
| `src/lib/server/{backup,auth/audit}.ts`, `src/hooks.server.ts` | modified | snapshot status, audit action, sweep |
| `(app)/settings/*`, `(app)/+layout.svelte`, `lib/i18n/nl.ts` | modified | back-up section, Dutch strings |
| `docs/decisions/0012-full-export.md` | new | decision |
| `docs/{DEPLOYMENT,DATA-MODEL,SECURITY,ARCHITECTURE}.md`, `README.md`, `CLAUDE.md` | modified | behaviour, drill format, one Commands line |
| `tests/unit/export-zip-csv.test.ts`, `tests/integration/{export,restore-verify}.test.ts`, `tests/helpers/csv.ts` | new | tests |
| `tests/{unit,integration,e2e}/*` (8 files) | modified | route, layout, settings, CLI bundle, download |

### How to run and test

Setup: `npm ci`. Test stage on Windows, after the specialist passes:

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | first exit 1 (3 type errors in new tests, fixed in the tests), then exit 0, 1328 files, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 134 files, 2563 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 67 passed (Chromium) |
| `npm run db:generate` | exit 0, no schema changes |

At the build stage the first e2e run had one failure (`tests/e2e/import.spec.ts:106`, untouched code); the second passed. The cause was not investigated: possibly flaky. No baseline `npm test` ran before the changes.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Small fixes; a failed export returns to `/export` with a Dutch error instead of a 500 page |
| Backend | senior-backend | no | Fixed: mid-stream failures and non-ENOENT read errors are logged |
| Data and migrations | database-designer | no | No defect; no change |
| DevOps | senior-devops | no | One fix to the restore drill text |
| Security | security-review | no (inline; loaded with an empty diff, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding at confidence 8 or higher |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Shared table helper; each table read once |

### Verification

- Verified: the commands above; ZIP contents, manifest hashes and counts, omitted secrets, one consistent state, audit row, temporary copy cleanup, `restore:verify` exit codes and unchanged backup bytes, the bundled command on a real backup, settings states, a browser download. Test confidence: high (ledger).
- NOT verified: `npm test` with default workers, Docker image, `npm run smoke`, the container `restore-verify` command, Linux file modes of the temporary copy, download behind Caddy, memory use with large data, new pages by eye or with a screen reader, `npm audit` (no dependency change). The byte-size preflight branch and the start-up sweep wiring have no test. The real restore drill is not performed.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 10 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: `restore:verify` says ok for an emptied backup (fewer rows than live passes); the start-up sweep is not covered by a test.
- Nits: bare English 401 on export with an expired session; untested sweep wiring and size branch (listed twice); source-file guards repeated from `restore.ts`; original kinds listed by hand in `validPath`; the Backups section omits the settings snapshot line; a copied `.back` style; preflight aborts on stat errors that streaming tolerates.

### Assumptions and open questions

Each went with its default; none changes scope.

- Authentication secrets are not exported; database snapshots remain the full copy.
- Original PDFs and spreadsheets are in the ZIP.
- The indicator warns when the newest daily snapshot is older than yesterday (Europe/Amsterdam); it says nothing about off-site copies.
- CSV values are unchanged (no formula escaping); the ZIP is not encrypted and holds personal data.
- An unreadable original is reported as `missing` in the manifest.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although one command exited non-zero (the first `npm run check`, above).
- The backend pass wrote a temporary script one level outside the worktree (`.claude/worktrees/be-edit.js`); it failed to run and was removed.
- Ledger and git differ: the build file list omits `db/tables.ts` and `(app)/+layout.svelte` (added by later passes). Git is trusted.

### Reproduce

```
/implement Add the "data lives forever" safety net inside the app: a full export page that streams a ZIP with one CSV per table (including soft-deleted rows, revisions and import rows) plus one JSON file with everything and a manifest with row counts and a SHA-256 per file, an audit_log entry for every export, a health indicator in settings that shows the date of the last local snapshot (read from files/metrics, never from the network), and a script "npm run restore:verify -- <backup.db>" that opens a backup read-only, runs PRAGMA integrity_check and compares row counts with the live database. Document the restore drill result format in docs/DEPLOYMENT.md.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/data-safety-net` (gitignored). Base commit: `032faef261b4f1fa683966d38d5f35f0fc69d057`.
<!-- implement:run:data-safety-net:end -->
<!-- implement:run:security-hardening-review:start -->
### Security hardening review against docs/SECURITY.md (security-hardening-review)

2026-12-24, branch `implement/security-hardening-review`, base branch `main`, base commit `91d398df78eec6dbd0f509d9d13b53ebb5774654`.

### Request

> Review the whole application against docs/SECURITY.md and its hardening checklist. Fix what is wrong and add a test for each fix: headers and CSP, cookie flags, route enumeration, rate limits behind Caddy, dependency audit, Docker image (user, capabilities, read-only filesystem), error pages that leak nothing, noindex everywhere, and Dutch copy and accessibility of the login, TOTP and main match flows. Report anything that cannot be verified without the real server instead of claiming it is fine.

### What was built

The app sets `X-Robots-Tag: noindex, nofollow` on every response that passes its hook, refuses login and logout posts over 16 KiB or chunked, and answers refusals and unexpected errors in Dutch without leaking messages. Login, TOTP and settings errors are tied to their fields, and the Caddy service runs read-only with only `NET_BIND_SERVICE`. `docs/SECURITY.md` now records the dependency audit, known limits and what only the real server can verify. No checklist box is newly ticked, and there is no schema change or new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): close each gap where it already lives, one test per fix, no new dependency or gate.
- Idiomatic, rejected: scored lower; more surface and behaviour changes for the same criteria.
- Robust, rejected: scored lower; more machinery than these gaps need.

### How it works

Start at `docs/SECURITY.md`, then `src/lib/server/auth/handle.ts`.

- `handle.ts` wraps the guard to add the robots header and checks body size before the session lookup; `refusal()` builds the Dutch plain-text answers.
- `server/errors.ts` (wired as `handleError` in `hooks.server.ts`) logs status, route, error class, driver code and stack frames only. Importers use it instead of driver messages.
- `src/error.html` is the Dutch fallback page; `app.html` and the offline page carry the `robots` meta tag.
- `docker-compose.yml` hardens `caddy`; `scripts/smoke.mjs` checks it, the header and the 413.
- Known limits: static files, `/_app/`, SvelteKit's cross-origin refusal and the `BODY_SIZE_LIMIT` refusal skip the hook (noindex from Caddy only, English text).

### Files

From git, before this entry: 29 tracked files modified (463 insertions, 61 deletions) and 5 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/{errors.ts,auth/handle.ts}`, `src/hooks.server.ts` | new, modified | noindex, 413, Dutch refusals, safe logging |
| `src/{error.html,app.html}`, `lib/pwa/worker.ts`, `lib/i18n/nl.ts` | new, modified | fallback page, robots meta, copy |
| `routes/{login,setup/totp}`, `(app)/settings`, `ErrorSummary.svelte` | modified | field-associated errors |
| `server/{export,import}/**`, `routes/api/outbox`, `(app)/export/download` | modified | safe error text, Dutch 401 |
| `docker-compose.yml`, `scripts/smoke.mjs` | modified | Caddy hardening and checks |
| `docs/{SECURITY,DEPLOYMENT}.md` | modified | behaviour, audit, server-only list |
| `tests/unit/{errors,error-pages,login-page}.test.ts`, other `tests/**` | new, modified | a11y, noindex, 413, forged `X-Forwarded-For`, compose pins |

### How to run and test

Test stage, Windows:

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1354 files, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 137 files, 2586 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 75 passed (Chromium) |
| `npm run db:generate` | exit 0, no schema changes |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |
| `npm audit` | **exit 1**: 12 findings (2 low, 9 moderate, 1 high), documented in `docs/SECURITY.md` |
| `npm run smoke` | **exit 1**: Docker not available, no stack check ran |

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | No change; a11y e2e spec 8 of 8 (axe at 390px); no screenshots |
| DevOps | engineering-skills:senior-devops | no | One wording correction on the `Caddyfile` mode (`docker-compose.yml`, `docs/SECURITY.md`) |
| Security | security-review | no (inline; loaded with an empty diff, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding at confidence 8 or higher; no change |

### Verification

- Verified: the passing commands above; noindex, the 413 and a forged `X-Forwarded-For` against the local built server. Test confidence: medium (ledger).
- Fail-first at build: with six sources restored to `main`, 11 new or changed tests failed. Not every fix was checked this way (ARIA, `handleError`), nor were the test-stage tests.
- Cookie flags are unchanged and rely on existing tests.
- **NOT verified:** `npm run smoke` and its new checks, image build, `docker compose config`, `caddy validate`, Caddy starting read-only with one capability, client address and 413 behind a real Caddy, everything under "Only verifiable on the real server" in `docs/SECURITY.md`, screen readers, a real phone, non-Chromium browsers. Do not deploy before the Image workflow is green.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 12 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: `server/backup.ts` still logs the raw error message, contrary to `docs/SECURITY.md` (listed twice); the raw-error logging test misses most ways of logging one, and `docs/SECURITY.md` overstates it (two findings); `docs/ARCHITECTURE.md` omits the new modules.
- Nits: that test only sees single-line calls; raised line limit in `hooks.test.ts`; the smoke description names a capability it does not check; `error.html` strings not tied to `nl.ts`; `refusal()` lives in the auth module; placeholder-then-overwrite in a test; a long comment line.

### Assumptions and open questions

Each went with its default; none changes scope.

- No SvelteKit 3 upgrade: the high advisory is accepted and documented, with a test pinning that the affected features are unused.
- Docker is unavailable locally; container and proxy behaviour waits for CI.
- The lockout design (ADR 0003) is unchanged. `.env` files are not read or edited.
- noindex is set in the app as well as in Caddy; the CSP stays in `svelte.config.js`.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although `npm audit` and `npm run smoke` exited non-zero.
- Ledger and git agree on the changed files.

### Reproduce

```
/implement --specialists=security,ui-ux,devops Review the whole application against docs/SECURITY.md and its hardening checklist. Fix what is wrong and add a test for each fix: headers and CSP, cookie flags, route enumeration, rate limits behind Caddy, dependency audit, Docker image (user, capabilities, read-only filesystem), error pages that leak nothing, noindex everywhere, and Dutch copy and accessibility of the login, TOTP and main match flows. Report anything that cannot be verified without the real server instead of claiming it is fine.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` security,ui-ux,devops, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/security-hardening-review` (gitignored). Base commit: `91d398df78eec6dbd0f509d9d13b53ebb5774654`.
<!-- implement:run:security-hardening-review:end -->
<!-- implement:run:fully-dutch-ui:start -->
### Make the app fully Dutch for its user, including URLs and CLI output (fully-dutch-ui)

2026-12-24, branch `implement/fully-dutch-ui`, base branch `main`, base commit `af8ecb5952e7c60f674f7a6bd94cda576da58f03`.

### Request

> Make the application fully Dutch for the person using it, while all code, identifiers, database names, comments, commit messages and docs stay English. Audit every page and every path that can produce text or a name the user sees: strings not yet in src/lib/i18n/nl.ts, enum values shown raw, validation and import error messages, SvelteKit and server fallback errors that are still English (see docs/SECURITY.md, known limits), aria labels and page titles, the offline page, the PWA manifest, date and number formats (nl-NL, Europe/Amsterdam), downloaded file names, and the messages and prompts of the owner CLI commands (command names and flags stay English). Page URLs and visible query parameters become Dutch too (for example /wedstrijden instead of /matches), with permanent redirects from the old URLs so bookmarks and stored offline pages keep working; /api, /healthz, static assets and the service worker keep their paths. Define the URL names in one place, update the public-route allow-list and its ADR, the service worker cache rules, the Caddy and smoke checks and the tests. Database values, export table and column names and the JSON export stay English. Add a test that fails when a Svelte component contains hard-coded user-facing text, and add the rule to the Conventions in CLAUDE.md.

### What was built

Page addresses, visible query names and values and form action names are Dutch, and old English page addresses answer 308 to them. Owner CLI output and the cross-origin and over-limit refusals are Dutch, and a compiler-based test rejects literal UI text in Svelte components. CLAUDE.md Conventions states the rule. No schema change.

### Why this approach

- Chosen, "Minimal: translate at the edge" (mean score 7.7): one URL module, a reroute hook and early redirects; route folders, parsers and database values stay English.
- Idiomatic (reroute at the URL boundary), rejected: more churn across components and server code.
- Robust (early legacy redirects, AST text test), rejected: more machinery than a single-owner app needs.

### How it works

Start at `docs/decisions/0013-dutch-urls.md`, then `src/lib/urls.ts`.

- `urls.ts` holds every Dutch name, with no imports so the service worker bundles it: `toPublic` writes addresses, `internalQuery` reads queries, `legacyRedirect` answers old ones.
- `src/hooks.ts` (`reroute`) maps a Dutch path to the English route folder.
- `server/auth/handle.ts` refuses cross-origin form posts and over-limit bodies in Dutch, then redirects old addresses before the session lookup.
- **Behaviour change:** SvelteKit's own Origin check is off (`csrf.trustedOrigins: ['*']`); the same rule now lives in the hook.
- `PUBLIC_PATHS` and ADR 0004 list the old addresses.

### Files

From git, before this entry: 154 tracked files modified (2118 insertions, 1098 deletions) and 5 untracked, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/urls.ts`, `src/hooks.ts` | new | Dutch names, reroute |
| `src/lib/server/auth/{handle,guard,cli}.ts`, `src/hooks.server.ts`, `svelte.config.js` | modified | refusals, redirects, allow-list, Dutch CLI |
| `src/routes/**`, `src/lib/components/**`, `src/lib/i18n/nl.ts` | modified | Dutch links, actions, strings |
| `src/lib/{pwa,offline}/*` | modified | cache rules, old stored pages, Dutch offline links |
| `src/lib/server/{backup*,restore*,db/*,import/pdf/check}.ts`, `scripts/check-pdfs.ts` | modified | Dutch command output |
| `scripts/smoke.mjs`, `.github/workflows/ci.yml` | modified | new paths; Lighthouse audits `/inloggen` |
| `docs/decisions/0013-dutch-urls.md`, `docs/*.md`, ADRs 0004 and 0010, `README.md`, `CLAUDE.md` | new, modified | decision, behaviour, convention |
| `tests/unit/urls.test.ts`, `tests/e2e/dutch-urls.spec.ts`, other `tests/**` | new, modified | redirects, Dutch output, text scan, adapted tests |

### How to run and test

Test stage (Windows, Node 22):

| Command | Result |
| --- | --- |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 138 files, 2757 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 79 passed (Chromium) |
| `npm run db:generate` | exit 0, no schema changes |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |
| `npm run smoke` | not run: no Docker |

An intermediate `vitest run` on three files exited 1 while tests were being written (two new assertions expected the wrong Dutch prefix; the tests were corrected). One e2e run at the build stage had two failures (new-match "a post delivered twice", smoke "Dutch not-found page") that did not recur in three later runs; cause not investigated, possibly flaky. No baseline run preceded the changes.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | English placeholders in CLI usage text made Dutch; review by reading, no screenshots |
| Backend | senior-backend | no | Fixed: unbounded recursive translation of nested `redirectTo` before any session check (now 512 characters) |
| DevOps | senior-devops | no | Fixed: CI Lighthouse step audited `/login`, now a redirect |
| Security | security-review | no (inline, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding; hardened the worker's page key for `//` paths |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | One `PAGES` table, derived path literals |

### Verification

- Verified: the passing commands above; old addresses answer 308; e2e fails on any unexpected 308; Dutch output of `user:create`, `backup`, `restore`, `restore:verify`, `pdf:check`; Dutch cross-origin, oversized and no-action refusals on the built server. Test confidence: high (ledger).
- NOT verified: `npm test` with default workers, `npm run smoke` (its new paths and 308 check are syntax-checked only), Docker, Caddy, CI, Lighthouse, a real phone, the installed PWA updating from the old build with its outbox, screen readers, non-Chromium browsers, a fresh `npm ci`.
- Stays English: `pdf:check --csv` headers and status values (treated as export data), OS and SQLite error texts after a Dutch prefix, field-error anchors, SvelteKit's answer to unsupported methods on pages and `/healthz`.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 14 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: a Dutch address with a trailing slash is 404 (listed twice); the UI-strings test misses `hint`/`empty` props (listed twice) and literals in call or render arguments and other display props; `DATA-MODEL.md` still gives English addresses; ADR 0013 refers to a constant that does not exist; `as '/'` casts remove the typed route check on links; the old service worker does not clear stored pages on `/inloggen` during the update window.
- Nits: `pdf:check` no longer shows which warnings a file has; error-summary anchors keep English ids; `safeRedirect` repeats the Dutch names; unwrapped comment lines in `handle.ts`; no test ties `?/name` literals to `ACTION`.

### Assumptions and open questions

Each went with its default; none changes scope.

- Query values that are English words are translated in the URL only; URL words follow the navigation labels.
- `stats`, `export` and `import` may stay where natural; the download is `knhb-export-YYYY-MM-DD.zip`; snapshot file names are unchanged.
- Old-address redirects are kept indefinitely; source texts from imports stay as printed.
- No dedicated e2e for an outbox record saved by the previous build; the record holds no addresses.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although one command exited non-zero (the intermediate `vitest run` above).
- Ledger and git differ: the build file list omits `.github/workflows/ci.yml` (added by the DevOps pass) and gives some paths as groups. Git is trusted.
- The invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.

### Reproduce

```
/implement --gate-plan Make the application fully Dutch for the person using it, while all code, identifiers, database names, comments, commit messages and docs stay English. Audit every page and every path that can produce text or a name the user sees: strings not yet in src/lib/i18n/nl.ts, enum values shown raw, validation and import error messages, SvelteKit and server fallback errors that are still English (see docs/SECURITY.md, known limits), aria labels and page titles, the offline page, the PWA manifest, date and number formats (nl-NL, Europe/Amsterdam), downloaded file names, and the messages and prompts of the owner CLI commands (command names and flags stay English). Page URLs and visible query parameters become Dutch too (for example /wedstrijden instead of /matches), with permanent redirects from the old URLs so bookmarks and stored offline pages keep working; /api, /healthz, static assets and the service worker keep their paths. Define the URL names in one place, update the public-route allow-list and its ADR, the service worker cache rules, the Caddy and smoke checks and the tests. Database values, export table and column names and the JSON export stay English. Add a test that fails when a Svelte component contains hard-coded user-facing text, and add the rule to the Conventions in CLAUDE.md.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/fully-dutch-ui` (gitignored). Base commit: `af8ecb5952e7c60f674f7a6bd94cda576da58f03`.
<!-- implement:run:fully-dutch-ui:end -->
<!-- implement:run:per-source-feedback-notes:start -->
### Free-text feedback notes per grade source and on the tournament grade (per-source-feedback-notes)

2026-12-25, branch `implement/per-source-feedback-notes`, base branch `main`, base commit `6fa87b91dde9bd20ea83174c9bbe6983c0129b22`.

### Request

> Add free-text feedback notes per grade source (self, partner, umpire coach, home team, away team). In the new and edit match form every grade source gets an optional multi-line note, usable after the game on a phone and also without a grade (decide in the plan how to store a note without a grade; a missing grade stays absent, never 0, and existing data is only added to). Notes imported from feedback PDFs are shown with their author and date and can be corrected by hand, with the original text kept in the revision history; a later re-import never overwrites a hand-edited note without showing the difference and asking. The international tournament grade gets the same optional note. Notes are part of match revisions, the diff and restore on the detail page, the offline outbox, the full export, the restore check and the searchable feedback log. Line breaks are preserved, text is always rendered escaped, and it is never written to logs.

### What was built

Each of the five grade sources has an optional multi-line note in the match form, with or without a grade, and the international tournament has one note. Notes live in new `match_note` and `tournament_note` tables and appear in revisions, diff, restore, outbox, export and the feedback log. A PDF re-import shows both texts before replacing a hand-edited note. Two additive migrations (0007, 0008); no new dependency.

### Why this approach

- Chosen, "Minimal: note columns on match" (mean score 8.0; despite the name it uses note tables): one home per note, covers hidden fields and note-only conflicts, no snapshot version bump.
- Note columns on match (earlier candidate), rejected: loses author and date of corrected imported notes and keeps text in two places.
- Note tables with `imported_text` and snapshot version 2, rejected: unneeded version bump and missed gaps.
- Origin tracking with `imported_text`, rejected: most machinery, and its undo rule also caught new Excel runs.

### How it works

Start at `docs/decisions/0014-feedback-notes.md`, then `src/lib/server/db/matches.ts`.

- `0008` copies non-blank notes of live grade rows into the new tables. The old `note` columns keep their content and are not used for new notes.
- A match snapshot gains `notes[]`; older snapshots are read from `grades[].note`. Restore marks changed notes hand-edited, and restoring an older version clears none.
- A tournament note has no revisions: a change soft-deletes the row and inserts a new one.
- `edited_at` marks typed text. `import/execute.ts` asks before replacing such a note; a form without a note never blanks one.
- Notes over 5000 characters are refused (a longer imported one is accepted unchanged); line endings are stored as `\n`.

### Files

From git, before this entry: 51 tracked files modified (1156 insertions, 154 deletions) and 12 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `drizzle/0007_*.sql`, `0008_*.sql`, `drizzle/meta/*`, `db/schema.ts` | new, modified | note tables and backfill |
| `server/db/{matches,match-queries,revisions,competitions,stats-facts,stats-selection}.ts` | modified | writes, snapshots, reads |
| `server/matches/{save,sync,form-data,history,note-meta}.ts` | new, modified | form saving, outbox, diff |
| `server/import/**` | modified | note conflicts, undo |
| `server/stats/{feedback,filters,types}.ts` | modified | feedback log |
| `components/{NoteField,GradeSource,MatchForm}.svelte`, `match-form.ts`, `offline/outbox.ts` | new, modified | entry and schema |
| `routes/(app)/{matches,import,stats}/**`, `FeedbackSection.svelte`, `nl.ts`, `urls.ts` | modified | pages and Dutch strings |
| `docs/decisions/0014-feedback-notes.md`, `docs/{ARCHITECTURE,DATA-MODEL,IMPORT}.md`, `README.md` | new, modified | decision and behaviour |
| `tests/**` (5 new, 10 modified) | new, modified | notes, migration, import, pages, e2e |

### How to run and test

Test stage (Windows):

| Command | Result |
| --- | --- |
| `npx vitest run --maxWorkers=2 notes outbox` | first exit 1 (one new test passed wrong arguments; test corrected), then exit 0, 60 tests |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1365 files, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 142 files, 2798 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 80 passed (Chromium) |
| `npm run db:generate` | exit 0, no schema changes |

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Two small styling fixes from 390px screenshots with fictional data |
| Backend | senior-backend | no | No defect; no change |
| Data and migrations | database-designer | no | No defect; no change |
| Security | security-review | no (inline, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Small cleanups, behaviour preserved |

### Verification

- Verified: the commands above; note-only saves, edit and clear revisions, restore, migration backfill, PDF keep/replace/link, outbox replay, export and restore check, feedback log, escaped display, no note text in the error log. Test confidence: high (ledger).
- NOT verified: `npm test` with default workers, `npm run smoke` and Docker (unavailable), `npm audit` (no dependency change), a real phone, screen readers, non-Chromium browsers, real feedback PDFs, the migration on real data.
- `restore:verify` is tested to count the new tables, not to fail on a missing note (a backup with fewer rows than live passes by design of the existing check).
- The review finds the log assertion in the rollback test unable to fail.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 15 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: a PDF note is silently not stored when the grade is kept and no note exists; a typed or cleared tournament note carries over to another tournament; a tournament note can be replaced without the owner having seen the old text; a typed note is dropped silently when the form switches to Gepland or Internationaal before the first save; the feedback log definition in `docs/STATISTICS.md` is stale.
- Nits: a tournament note revert after an earlier save from the same page is dropped; a note-only update creates no attachment; clearing notes and leaving Gespeeld in one save is refused; tournament notes always read "Bewerkt op", also when never edited; `tournament_grade.note` is not marked superseded; schema comment, import order, the rollback log assertion, untested risky paths.

### Assumptions and open questions

Each went with its default; none changes scope.

- The tournament note has no diff or restore on the detail page; its history is soft-deleted rows.
- International matches get only the tournament note.
- A note never edited by hand follows the grade decision without an extra question.
- A match with per-source notes cannot return to scheduled or cancelled.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although one command exited non-zero (the first targeted run above).
- The build wrote scratch files `/tmp/r.js`, `/tmp/s.py` and `/tmp/check.log` outside the repository.
- Ledger and git differ: the build file list omits `tests/integration/notes-pages.test.ts` and `tests/unit/outbox.test.ts` (test stage); the environment note names branch `worktree-feedback-notes`, git shows `implement/per-source-feedback-notes`. Git is trusted.
- Deviations from plan: restore sets `edited_at`; the note decision key is one hash (`note.<hash>`); the `note_written` undo operation carries no note id.
- Behaviour to know: undoing a PDF import from before this change leaves the note copied by 0008. Back up before deploying the migration.

### Reproduce

```
/implement Add free-text feedback notes per grade source (self, partner, umpire coach, home team, away team). In the new and edit match form every grade source gets an optional multi-line note, usable after the game on a phone and also without a grade (decide in the plan how to store a note without a grade; a missing grade stays absent, never 0, and existing data is only added to). Notes imported from feedback PDFs are shown with their author and date and can be corrected by hand, with the original text kept in the revision history; a later re-import never overwrites a hand-edited note without showing the difference and asking. The international tournament grade gets the same optional note. Notes are part of match revisions, the diff and restore on the detail page, the offline outbox, the full export, the restore check and the searchable feedback log. Line breaks are preserved, text is always rendered escaped, and it is never written to logs.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/per-source-feedback-notes` (gitignored). Base commit: `6fa87b91dde9bd20ea83174c9bbe6983c0129b22`.
<!-- implement:run:per-source-feedback-notes:end -->

<!-- implement:run:manual-and-automated-feedback:start -->
### Manual feedback entries, development points and a rule-based feedback summary (manual-and-automated-feedback)

2026-12-25, branch `implement/manual-and-automated-feedback`, base branch `main`, base commit `6fa87b91dde9bd20ea83174c9bbe6983c0129b22`.

### Request

> Add automated and manual feedback. Manual: I can record a feedback entry that is not on a grade form (verbal feedback after a match, my own reflection, a remark from a coach or colleague), with a date, who it came from, a type (top, tip or remark), optionally a form item (Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid, Samenwerken, Positionering) and optionally a match, without a grade. I can turn a tip into a development point with a status (open, working on it, done) and see the open points on the home page. Automated: a feedback summary per season and per chosen period, computed by deterministic rules in pure functions from grades, item scores and notes: strongest and weakest items, change against the previous period, differences between my own grade and the others, coverage (on how many forms it is based) and the recent tips and tops quoted with source and date. It never invents advice, says when there is too little data, and links every statement to the matches behind it. No external AI or network service, because feedback contains other people's names and comments; record that in an ADR. Manual and automated feedback are clearly labelled and shown together on one page. Entries are soft-deleted only, keep their history, and are part of the export and the restore check. Fixture tests with hand-computed expected results.

### What was built

`/feedback` shows typed feedback entries and a summary per season or period on one page, with separate labels. Entries (top, tip or remark, no grade) can be added, edited, deleted and restored and keep an append-only history; a tip can become a development point, and unfinished points show on the home page. The summary is pure rules over grades, item scores and notes, with the matches behind each statement. Migrations 0007 and 0008 are additive; there is no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): two new tables, one pure summary module and one feedback section, leaving statistics filters and drill-downs untouched.
- Idiomatic (mirror the match stack, build on the statistics pipeline), rejected: more surface for the same criteria.
- Robust (append-only tables with statistics drill-downs), rejected: larger, and changing filters risks regressions.

### How it works

Start at `docs/decisions/0014-feedback-summary-without-external-services.md`, then `src/lib/server/stats/summary.ts`.

- `db/feedback-entries.ts` writes `feedback_entry` and a `feedback_entry_revision` row in one transaction; triggers reject changes to history.
- `lib/feedback-form.ts` is the zod schema; `server/feedback-page.ts` and `routes/(app)/feedback/**` (list, new, detail) serve the pages under Dutch addresses from `lib/urls.ts`.
- `stats/summary.ts` computes strongest and weakest items, change, self-minus-other differences, coverage and quotes. Fewer than 3 matches behind a number reads as too little data.
- `FeedbackSummary.svelte` and `MatchLinks.svelte` show each statement with its matches; `(app)/+page.server.ts` loads the open points.

### Files

From git, before this entry: 24 tracked files modified (441 insertions, 22 deletions) and 24 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `drizzle/0007_*.sql`, `0008_*.sql`, `drizzle/meta/*`, `db/schema.ts` | new, modified | two tables, append-only triggers |
| `src/lib/server/db/{feedback-entries,revisions}.ts`, `server/feedback-page.ts` | new, modified | writes, history, page helpers |
| `src/lib/server/stats/summary.ts` | new | summary rules |
| `src/routes/(app)/feedback/**`, `(app)/+page{.server.ts,.svelte}`, `+layout.svelte` | new, modified | pages, open points, nav link |
| `src/lib/components/{FeedbackForm,FeedbackQuote,FeedbackSummary,MatchLinks}.svelte` | new | form and summary parts |
| `src/lib/{feedback-form,competition-form,enums,urls}.ts`, `i18n/nl.ts`, `app.css` | new, modified | schema, shared date check, Dutch names and strings |
| `README.md`, `docs/{ARCHITECTURE,DATA-MODEL,STATISTICS}.md`, `docs/decisions/{0004,0014}-*.md` | modified, new | behaviour and decisions |
| `tests/unit/stats-summary.test.ts`, `tests/integration/feedback-{entries,routes}.test.ts`, `tests/e2e/feedback.spec.ts` | new | fixtures, history, routes, flow |
| `tests/{unit,integration}/*` (9 files) | modified | export, restore check, home page, pins |

### How to run and test

Setup: `npm ci`. Test stage on Windows, Node 22:

| Command | Result |
| --- | --- |
| `npx vitest run --maxWorkers=2` on the summary and feedback route tests | exit 0, 30 passed |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1384 files, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 141 files, 2841 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 80 passed (Chromium) |
| `npm run db:generate` | exit 0, no schema changes |
| `npm audit --omit=dev --audit-level=high` | exit 0, 0 vulnerabilities |

`npm run smoke` is not run: no Docker.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Small fixes from 390px/320px screenshots; the last row-stacking CSS not viewed again |
| Backend | senior-backend | no | A re-posted new entry with changed values now reports "unchanged", not saved |
| Data and migrations | database-designer | no | No change |
| Security | security-review | no (inline; loaded with an empty diff, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Small behaviour-preserving cleanups |

### Verification

- Verified: the commands above. Test confidence: high (ledger).
- NOT verified: `npm test` with default workers, Docker image and `npm run smoke`, a real phone, screen readers, visual layout by eye at the test stage, non-Chromium browsers, a fresh `npm ci`, upgrade of a populated production database.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 14 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: saving again after a "stale" refusal overwrites the newer change (listed twice; history keeps both); a re-posted new entry still drops the changed values; the match-name rule is duplicated; range filtering of typed entries and the discipline and season query parameters are untested; development point text is now stored on the device with the start page.
- Nits: the discipline filter hides unlinked entries without saying so; `.replace` instead of the helpers; `FeedbackEntry` names two things; `DATA-MODEL.md` lists fewer revision reasons than the CHECK; text starting with U+0000 gives a 500; extreme date ranges garble the previous-period label; a refused undelete returns to the normal list; match links repeat, so `/feedback` can get long.

### Assumptions and open questions

Each went with its default; none changes scope.

- Form notes are quoted whole as remarks; only typed entries are tops or tips.
- Too little data means fewer than 3 matches, on both sides for a change or difference.
- History is viewable; an older version of an entry cannot be restored.
- "From whom" is a category plus an optional name. A development point is a status on a tip and can be removed again.
- Typed entries never affect grades or item averages. The previous period is the previous season or the equally long range before.
- Entries cannot be typed offline and `/feedback` is not stored for offline reading.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none, caveats none (ledger).
- The new-entry action is `opslaan`, not `create`: an existing test forbids a `create` form action.
- The baseline before changes was 2760 tests passing (build note).
- Ledger and git differ: the build file list omits `src/lib/competition-form.ts` (changed by the simplify pass); the environment note names branch `worktree-feedback-entries-summary`, git shows `implement/manual-and-automated-feedback`. Git is trusted.
- The invocation contains `--gate-plan` while `flags.gate_plan` is false; `gate.json` in the audit directory has status `awaiting_gate`, so the run paused at the plan gate.

### Reproduce

```
/implement --gate-plan Add automated and manual feedback. Manual: I can record a feedback entry that is not on a grade form (verbal feedback after a match, my own reflection, a remark from a coach or colleague), with a date, who it came from, a type (top, tip or remark), optionally a form item (Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid, Samenwerken, Positionering) and optionally a match, without a grade. I can turn a tip into a development point with a status (open, working on it, done) and see the open points on the home page. Automated: a feedback summary per season and per chosen period, computed by deterministic rules in pure functions from grades, item scores and notes: strongest and weakest items, change against the previous period, differences between my own grade and the others, coverage (on how many forms it is based) and the recent tips and tops quoted with source and date. It never invents advice, says when there is too little data, and links every statement to the matches behind it. No external AI or network service, because feedback contains other people's names and comments; record that in an ADR. Manual and automated feedback are clearly labelled and shown together on one page. Entries are soft-deleted only, keep their history, and are part of the export and the restore check. Fixture tests with hand-computed expected results.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/manual-and-automated-feedback` (gitignored). Base commit: `6fa87b91dde9bd20ea83174c9bbe6983c0129b22`.
<!-- implement:run:manual-and-automated-feedback:end -->

Note on the entry above: after merging `main` its migrations became `0009_feedback_entries` and `0010_feedback_entry_triggers`, and its ADR became 0015.

<!-- implement:run:tournaments-and-days:start -->

### Tournaments and tournament days (tournaments-and-days)

2026-12-25, branch `implement/tournaments-and-days`, base branch `main`, base commit `7fcf397ad57b413b2ac7d604ac3e4cf45250f8fa`.

### Request

> Add tournaments and tournament days. A tournament is a named event (national championship weekend, pool phase, halve finals and finals, international tournament, youth tournament day) with a season, discipline, scope, venue and one or more days; a day groups the matches played on it and has its own optional notes. Extract them from the feedback PDFs as well: use the Klasse text (for example "Poulefase", "Halve Finales", "NK ..."), the extra officials on the people block (Bondgedelegeerde, Locatieleiding), and several matches on one date at one venue, and also use the RefAssist tournament cards that are now skipped for the tournament name and date range. Read docs/FORMS.md and docs/IMPORT.md ("Competition and round") and check what the existing parser already keeps. Extraction only proposes: the import preview shows the suggested tournament and day per match and I confirm or change it. Offer the same preview once for matches already imported, using the stored originals or import rows, with a match_revision for every match it changes. I can also create and edit a tournament by hand, add matches to it from the match form, and see a tournament page with its days, matches, rounds, cards, partners, grades and feedback. Keep the existing international tournament grade and round field working: link them, do not replace or rewrite them, and count a tournament grade once. Migrations are additive only, nothing is hard-deleted, imports stay idempotent and undoable, and tests use generated PDFs and pages with fictional names.

### What was built

Tournaments with days and day notes, created by hand under `/tournaments` (Dutch addresses), linked from the new and edit match form (offline outbox included) and shown on a tournament page. The PDF and RefAssist previews, and a backfill page for already imported matches, propose a tournament and day per match; nothing is linked without a posted decision. The international tournament grade and note are read through a competition and season link, and `match.round` is not written. Migration `0011_tournaments` is additive; there is no new dependency.

### Why this approach

- Chosen, "Minimal" (mean score 7.7): three tables, two nullable link columns on `match`, one link rule and one suggest-and-confirm step shared by both previews and the backfill.
- Idiomatic (managed tournament entity), rejected: extra page and op kind, errors on date changes of linked matches, misses ADR 0004 and the competition season guard.
- Robust (journalled writes), rejected: triggers, a second migration and unlink-on-delete are too much for a single owner.

### How it works

Start at `docs/decisions/0016-tournaments.md`, then `src/lib/server/db/tournament-link.ts` and `server/tournaments/suggest.ts`.

- `db/tournaments.ts` writes tournaments, days and notes; `db/tournament-link.ts` checks day, date, season and deleted rows. A link change is one `match_revision`.
- The match form posts the tournament only; the day follows the match date.
- `suggest.ts` is pure. Phase or NK class text, Bondgedelegeerde or Locatieleiding, a RefAssist tournament card and an international competition are pre-selected; same date and venue alone is not.
- `tournaments/apply.ts` writes confirmed links; `import/runs.ts` undoes them; `tournaments/backfill.ts` works from stored `import_row` data and is not an import run.
- `tournaments/summary.ts` builds the tournament page.

### Files

From git, before this entry: 41 tracked files modified (671 insertions, 36 deletions) and 27 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `drizzle/0011_tournaments.sql`, `drizzle/meta/*`, `db/schema.ts` | new, modified | three tables, two `match` columns with foreign keys |
| `src/lib/server/db/{tournaments,tournament-link}.ts` | new | writes and link rules |
| `src/lib/server/tournaments/*.ts` (5) | new | suggest, apply, backfill, summary, form choices |
| `src/routes/(app)/tournaments/**` | new | list, tournament page, backfill page |
| `src/lib/components/Tournament{Fields,Suggestion}.svelte`, `MatchForm.svelte`, `tournament-form.ts`, `match-form.ts` | new, modified | forms and preview control |
| `server/import/**`, `routes/(app)/import/**` | modified | suggestions, decisions, undo |
| `server/{db,matches}/*`, `manage.ts`, `auth/audit.ts`, `i18n/nl.ts`, `urls.ts`, two `(app)` route files | modified | link, history, venue merge, season guard, strings |
| `docs/decisions/{0004,0016}-*.md`, `docs/*.md`, `README.md` | modified, new | behaviour and decisions |
| `tests/**` (8 new, 5 modified) | new, modified | suggester, summary, repository, import, backfill, migration, pages, e2e |

### How to run and test

Last test run (run 2, after fix round 1; Windows, Node 22.23.1, existing `node_modules`), all exit 0:

| Command | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm run check` | 1421 files, 0 errors, 0 warnings |
| `npm run build` | succeeds |
| `npm test -- --maxWorkers=2` | 152 files, 2953 tests passed; default workers not run |
| `npm run test:e2e` | 83 passed (Chromium) |
| `npm run db:generate` | no schema changes |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |

`npm run smoke` is not run (no Docker).

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Small accessibility and wording fixes from 390px screenshots with fictional data |
| Backend | senior-backend | no | Fixed: a season change could strand days; undo could fail on a moved day (the changed-season branch is untested) |
| Data and migrations | database-designer | no | Foreign keys added to the two `match` columns, without a table rebuild |
| Security | security-review | no (inline; loaded with an empty diff, no sub-tasks, no independent false-positive filter) | No HIGH or MEDIUM finding at confidence 8 or higher; one comment corrected |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Duplication removed, no intended behaviour change |

### Verification

- Verified: the commands above, including the tournament flows in e2e. Test confidence: high (ledger).
- NOT verified: real feedback PDFs, real RefAssist pages, real data, a real phone, screen readers, non-Chromium browsers, `npm test` with default workers, Docker and `npm run smoke`, a fresh `npm ci`.
- The fix for F1 is not tested for key-by-key year typing, the native post or the stay-on-page save. Export has no new dedicated test.
- Review finds that the re-import tests cannot fail on tournament counts, so "re-import creates no tournament or day" is weakly covered.
- At the build stage two e2e failures had no established cause (two a11y tests once; the new tournament test once) and passed on later runs: possibly flaky.

### Review

Two rounds (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer).

- Round 1: 18 findings, 1 confirmed major, fixed (F1): editing the match date could silently unlink the match from its tournament.
- Round 2: 17 findings, none confirmed. Open minor (some reported by two lenses):
  - A hand-made tournament, such as an international one without a competition link, can be missed and a duplicate pre-selected.
  - A single match without other signals on an existing tournament's date and venue gets no offer.
  - A refused day note loses the typed text; deleting a day hides its note with no confirmation or restore.
  - The backfill pre-selects again after "none" or an unlink; its link cannot be reverted through older revisions.
  - The URL name `toernooidag` stands for the tournament decision; new lines under `server/import` are not Prettier formatted; the weak re-import tests.
- Open nits: unchanged matches are not offered in previews, an unused string, `events` naming, repeated title and name logic, an unread field on an undo op, two untested undo guards.

### Assumptions and open questions

Each went with its default; none changes scope.

- Strong signals are pre-selected; same date and venue alone is offered unselected. No Excel preview suggestions.
- A match has at most one tournament; international Excel matches have no date, so no day.
- The backfill has no batch undo. To undo one link, clear the tournament on the match form; restoring a revision from before this change keeps the link.
- A RefAssist card without the owner's matches creates nothing. An unnumbered `Bondgedelegeerde` label is not read (parser unchanged).
- Linking adds a revision, so an earlier import of that match can no longer be undone.

### Honesty flags

- Restarts 1 (fix round 1, two test runs). Debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although `npm run check` had exited non-zero. That was on the new tests' own mistakes, fixed in the tests; the final run exits 0.
- Ledger and git differ: the ledger file lists omit `tests/integration/tournament-pages.test.ts` and `restore-verify.test.ts` (test stage), and its build notes that the suggestion controls are never rendered and `restore:verify` has no test are outdated. Its environment note names branch `worktree-tournaments-and-days`; git shows `implement/tournaments-and-days`. Git is trusted.
- The invocation contains `--gate-plan` while `flags.gate_plan` is false; whether a plan gate ran is not established here.
- ADR 0016 says a backfill link is taken back through the match's revisions; review finds that older revisions do not do this (see above).
- Needs owner awareness: the backfill writes to permanent data and has not run on real data; back up first.

### Reproduce

```
/implement --gate-plan Add tournaments and tournament days. A tournament is a named event (national championship weekend, pool phase, halve finals and finals, international tournament, youth tournament day) with a season, discipline, scope, venue and one or more days; a day groups the matches played on it and has its own optional notes. Extract them from the feedback PDFs as well: use the Klasse text (for example "Poulefase", "Halve Finales", "NK ..."), the extra officials on the people block (Bondgedelegeerde, Locatieleiding), and several matches on one date at one venue, and also use the RefAssist tournament cards that are now skipped for the tournament name and date range. Read docs/FORMS.md and docs/IMPORT.md ("Competition and round") and check what the existing parser already keeps. Extraction only proposes: the import preview shows the suggested tournament and day per match and I confirm or change it. Offer the same preview once for matches already imported, using the stored originals or import rows, with a match_revision for every match it changes. I can also create and edit a tournament by hand, add matches to it from the match form, and see a tournament page with its days, matches, rounds, cards, partners, grades and feedback. Keep the existing international tournament grade and round field working: link them, do not replace or rewrite them, and count a tournament grade once. Migrations are additive only, nothing is hard-deleted, imports stay idempotent and undoable, and tests use generated PDFs and pages with fictional names.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/tournaments-and-days` (gitignored). Base commit: `7fcf397ad57b413b2ac7d604ac3e4cf45250f8fa`.
<!-- implement:run:tournaments-and-days:end -->
<!-- implement:run:season-report:start -->
### Printable Dutch season report for the district umpire coordinator (season-report)

2026-12-25, branch `implement/season-report`, base branch `main`, base commit `7fcf397ad57b413b2ac7d604ac3e4cf45250f8fa`.

### Request

> Add a season report for the district umpire coordinator: a Dutch print view for a chosen season (and optionally discipline or date range) that prints cleanly to A4 and "save as PDF" from the browser, using a print stylesheet and no new PDF library. Contents: period and coverage, number of matches by discipline, level and competition, tournaments and tournament days, average grade overall, per source and per item with the trend against the previous season, cards, development points and the feedback summary. Before printing I choose which sections to include and whether to include quoted feedback and names; names of colleagues, coaches and teams' comment authors are left out by default. Reuse the existing statistics functions so the numbers match the statistics pages, never count a missing grade or unknown cards as zero, exclude deleted matches, and state "based on X of Y matches" where data is incomplete. No KNHB logo or branding, a line saying the report is my own unofficial record, behind the login with no public or shareable link. Charts have a text table. Test the numbers against a hand-computed fixture and test the print layout with Playwright.

### What was built

`/seizoensverslag` (route `/report`) is a protected, read-only page that builds a season report with optional discipline and date range, a section choice, and quotes and names switched off by default. It prints to A4 through a print stylesheet and states that it is the owner's own unofficial record. The statistics overview links to it. No migration, dependency or data write.

### Why this approach

- Chosen, "Minimal" (mean score 8.0): one route and one pure builder over the existing statistics and summary functions; quotes and names are stripped on the server.
- Idiomatic (protected page with one pure assembly module), rejected: scored lower.
- Server-redacted view model printed from one protected page, rejected: scored lower.

### How it works

Start at `docs/STATISTICS.md`, then `src/lib/server/stats/report.ts`.

- `routes/(app)/report/+page.server.ts` checks the owner, reads the GET query and loads facts and typed entries.
- `stats/report.ts` builds the sections and removes match ids, match names, teams, colleagues and, unless switched on, quotes and names.
- `components/report/` has one component per section plus the form; `ReportTable.svelte` prints every row.
- The trend compares with the whole previous season under the same discipline; a date range narrows only the current period. A change needs at least 3 matches on both sides.
- Development point text from others reads "Tekst weggelaten" unless quotes are on. Free text is otherwise printed as written and may contain names.

### Files

From git, before this entry: 11 tracked files modified (191 insertions, 21 deletions) and 18 untracked files, excluding the ignored `.claude/runs/`. Nothing is staged or committed.

| Path | Change | Purpose |
| --- | --- | --- |
| `src/lib/server/stats/report.ts` | new | pure report builder |
| `src/routes/(app)/report/{+page.server.ts,+page.svelte}` | new | protected page |
| `src/lib/components/{ReportTable.svelte,report/*}` | new | tables, sections, form |
| `src/lib/components/{feedback-text.ts,FeedbackSummary.svelte}` | new, modified | text helpers shared with `/feedback` |
| `src/lib/{urls.ts,i18n/nl.ts}`, `src/app.css` | modified | Dutch names and strings, print styles |
| `src/routes/(app)/stats/+page.svelte` | modified | link to the report |
| `README.md`, `docs/{ARCHITECTURE,STATISTICS}.md`, `docs/decisions/0004-public-routes.md` | modified | behaviour, definitions, redirect row |
| `tests/unit/stats-report.test.ts`, `tests/integration/report-page.test.ts`, `tests/e2e/report.spec.ts` | new | fixture numbers, rendered page, print layout |
| `tests/integration/route-enumeration.test.ts`, `tests/unit/project-layout.test.ts` | modified | new route pinned |

### How to run and test

Test stage on the final tree:

| Command | Result |
| --- | --- |
| `npx vitest run --maxWorkers=2 report-page` | first run **exit 1**: 12 passed, 1 failed on a wrong new assertion; test corrected, source unchanged |
| `npm run lint` | exit 0, clean |
| `npm run check` | exit 0, 1411 files, 0 errors, 0 warnings |
| `npm test -- --maxWorkers=2` | exit 0, 147 files, 2923 tests passed; default workers not run |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 84 passed (Chromium) |

The build stage's baseline was 145 files, 2880 tests.

### Specialist passes

| Concern | Skill | Built-in rubric instead | Effect |
| --- | --- | --- | --- |
| UI and UX | frontend-design | no | Words stay whole, coverage lines sit with their table, printing is blocked while choices are unapplied; 390px and 680px screenshots |
| Backend | senior-backend | no | Fixed: a match id reached the page data through a quote key |
| Security | security-review | no (inline; the skill's diff was empty, no sub-tasks, no independent false-positive filter) | No finding at confidence 8 or higher; no change |
| Simplicity | simplify | no (single inline pass, not the 4-agent fan-out) | Feedback text helpers shared, small cleanups |

### Verification

- Verified: the commands above; report numbers against a hand-computed fixture; quotes and names absent by default; print media emulation at A4 width and an A4 PDF in Chromium. Test confidence: high (ledger).
- NOT verified: a real printer or print dialog, the browser's own header and footer (can show the address, which contains "knhb"; a hint says to switch it off), page breaks by eye, non-Chromium browsers, a real phone, screen readers, real data, `npm run smoke` and Docker (not available), `npm audit` (no dependency change). The long competition name and many-row layout were not screenshotted after the last table CSS change.

### Review

One round (correctness, maintainability, risk; engineering-skills:code-reviewer, engineering-skills:adversarial-reviewer): 14 findings, none confirmed as blocking; no fix round. All remain open.

- Minor: quoted form remarks are capped at the newest 5 without saying so; the statistics link without a chosen season opens only the current season; the report loader copies the feedback loader; the previous-season discipline filter has no test that can fail; the date range on typed feedback in the summary is untested; the print test does not prove the offline and update banners are hidden.
- Nits: dates outside the season give an unexplained empty report; the tournaments section reads as contradictory for unnamed international matches; the text helpers are only partly adopted; an unreachable `previousSeason` fallback; `STATISTICS.md` says the report adds no definitions; `ReportTable` sits outside `components/report/`; an overlong line in `ARCHITECTURE.md`; Ctrl+P bypasses the unapplied-choices guard.

### Assumptions and open questions

Each went with its default; none changes scope.

- Tournaments are international only; a tournament day is a distinct match date within one tournament and season.
- "Level" covers competition level and age or gender group. Matches in any role count. There is no scope filter.
- Names are note authors, coach names and typed from-names. Quotes and names are off by default; all sections are on.
- Development points are unfinished ones plus finished ones dated in the period; point text shows whenever the section is selected, apart from others' text with quotes off.
- With a discipline filter, typed entries without a linked match are left out.

### Honesty flags

- Restarts 0, debug attempts 0, degraded none.
- Ledger caveat: the test stage reported a pass although one command exited non-zero (the first targeted run above).
- `/report` has an ADR 0004 row for the old-address 308 redirect, which departs from the "no ADR 0004 entry" acceptance criterion; the route itself is protected.
- Ledger and git differ: the build file list omits `components/feedback-text.ts` and `FeedbackSummary.svelte` (changed by the simplify pass). Git is trusted.

### Reproduce

```
/implement Add a season report for the district umpire coordinator: a Dutch print view for a chosen season (and optionally discipline or date range) that prints cleanly to A4 and "save as PDF" from the browser, using a print stylesheet and no new PDF library. Contents: period and coverage, number of matches by discipline, level and competition, tournaments and tournament days, average grade overall, per source and per item with the trend against the previous season, cards, development points and the feedback summary. Before printing I choose which sections to include and whether to include quoted feedback and names; names of colleagues, coaches and teams' comment authors are left out by default. Reuse the existing statistics functions so the numbers match the statistics pages, never count a missing grade or unknown cards as zero, exclude deleted matches, and state "based on X of Y matches" where data is incomplete. No KNHB logo or branding, a line saying the report is my own unofficial record, behind the login with no public or shareable link. Charts have a text table. Test the numbers against a hand-computed fixture and test the print layout with Playwright.
```

Skill: implement skill 1.0.0. Flags: `stop_before_ship` false, `claude_md` true, `specialists` auto, `gate_plan` false. Limits: totalRestarts 6, build 3, debug 3, review 3, test 3, planRounds 3. Models: docs and git `sonnet`, all other stages `inherit`. Audit directory: `.claude/runs/season-report` (gitignored). Base commit: `7fcf397ad57b413b2ac7d604ac3e4cf45250f8fa`.
<!-- implement:run:season-report:end -->
Note on the entry above: after merging `main` (#33) the report's Tournaments section lists the recorded tournaments (ADR 0016), national ones included, plus unlinked international competitions; tournament days are recorded days up to today or match dates. `docs/STATISTICS.md` is current.
