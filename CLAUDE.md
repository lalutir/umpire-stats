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

Fill in and keep current as the scaffold lands (the `/implement` run log below is not a substitute):

- Install: `npm ci`
- Dev: `npm run dev`
- Test: `npm test` (unit/integration), `npm run test:e2e`
- Lint/format/typecheck: `npm run lint`, `npm run format`, `npm run check`
- DB: `npm run db:generate`, `npm run db:migrate`
- Create the owner account: `npm run user:create -- <email>` (there is no public sign-up)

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
