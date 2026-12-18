# knhb-statistieken

Personal PWA for a KNHB hockey umpire (outdoor and indoor) to log officiated matches, the grades and feedback received, cards and partners, and see statistics. Replaces an Excel sheet. Single owner, private, hosted at https://knhb-statistieken.lalutir.com. Unofficial: not affiliated with the KNHB; never use KNHB logos or branding.

Read `README.md` for the overview and `docs/` for detail before changing anything structural:
`docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/FORMS.md`, `docs/SECURITY.md`, `docs/IMPORT.md`, `docs/DEPLOYMENT.md`, `docs/decisions/` (ADRs).

## Non-negotiable rules

1. **Data is kept forever.** Never hard-delete user data. "Delete" means set `deleted_at`. Changes to a match write a row to `match_revision` (full JSON snapshot). Migrations must never drop or rewrite data destructively: add columns/tables, backfill, and only remove things in a later, separately reviewed migration with a data-preserving export first. No retention jobs, no TTLs, no cache-as-source-of-truth.
2. **Everything is behind login.** No public pages except the login page, the PWA manifest/icons and the service worker. Every API route and page load checks the session. New routes are protected by default; opting out needs an ADR.
3. **No secrets in git.** Config comes from environment variables (`.env.example` lists them). Never read, print or commit `.env`, `deploy/certs/`, `data/`, or `import/private/`.
4. **Import is idempotent.** Re-running an import must never create duplicates. Every imported row carries `source` and `external_id` (or a stable hash) and goes through `import_run`/`import_row` (see `docs/IMPORT.md`).
5. **Dates and times** are stored as ISO 8601 in UTC plus the local `Europe/Amsterdam` wall-clock date for the match. Display in `Europe/Amsterdam`. Seasons run across calendar years (e.g. `2026-2027`).

## Stack (defaults, recorded in `docs/decisions/0001-stack.md`)

TypeScript, Node 22, SvelteKit 2 with `adapter-node`, SQLite (better-sqlite3, WAL mode) with Drizzle ORM and SQL migrations, `@vite-pwa/sveltekit`, Vitest (unit/integration), Playwright (e2e). Caddy reverse proxy, Docker Compose, Litestream replication to DigitalOcean Spaces. If you want to deviate, write an ADR first.

## Commands

Keep current as the app grows (the `/implement` run log below is not a substitute). Node 22 (`.nvmrc`):

- Install: `npm ci` (`.npmrc` skips install scripts, see ADR 0001); once per machine for e2e: `npx playwright install chromium`
- Dev: `npm run dev`; production build: `npm run build`, then `node build` (adapter-node reads `ORIGIN`, `PORT`, `HOST`; see `.env.example`)
- Test: `npm test` (unit/integration), `npm run test:e2e` (Playwright, builds and serves the app itself on port 4178)
- Lint/format/typecheck: `npm run lint` (Prettier check + ESLint), `npm run format`, `npm run check`
- DB: `npm run db:generate`, `npm run db:migrate` (read `DATABASE_PATH` from the shell, default `./data/app.db`; Vite dev does not load `.env` into the process environment)
- PWA icons: `npm run icons:generate` (regenerates `static/icons/*.png` from `static/icons/icon.svg`)
- Create the owner account: `npm run user:create -- <email>` (coming with the auth step; there is no public sign-up)

## Conventions

- UI language: Dutch (nl-NL), strings in one place (`src/lib/i18n/nl.ts`) so English can be added. Code, comments, commit messages, docs: English.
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
