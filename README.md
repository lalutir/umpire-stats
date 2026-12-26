# knhb-statistieken

A private, installable web app (PWA) for a KNHB hockey umpire to log every match officiated, outdoor and indoor, and to see statistics per season, competition, level, partner and team. It replaces an Excel sheet and is not tied to any one spreadsheet or device.

Live at: https://knhb-statistieken.lalutir.com (login required)

> Unofficial personal project. Not affiliated with or endorsed by the KNHB. No KNHB branding is used.

## Goals

- Log a match in seconds from a phone, even with poor reception in a sports hall.
- Cover the national competitions as well as the ones already in the Excel sheet.
- A statistics screen (teams, scorelines, cards, grades, competitions, colleagues and more, see `docs/STATISTICS.md`). Per match, track the grades received (self, partner, umpire coach, home and away team), cards and partner, with statistics per season, national vs international, competition and partner (exact list in `docs/DATA-MODEL.md`).
- **All data is kept forever**: nothing is hard-deleted, every edit is versioned, the database is backed up daily (with a copy off the server made by hand).
- Everything is behind a secure login. There is no public sign-up.

## Status

The SvelteKit scaffold has landed: an installable PWA shell (Dutch manifest and icons), a public `/healthz`, a placeholder home page, tooling (ESLint, Prettier, Vitest, Playwright) and the production Dockerfile. The database layer has landed too: a Drizzle schema with committed SQL migrations, a match repository that writes a revision for every change, soft delete and an append-only audit log (`docs/decisions/0005-database-conventions.md`); nothing uses it yet. The auth step has landed too: login with argon2id and mandatory TOTP, server-side sessions, rate limiting, a default-deny request guard, a nonce-based CSP, and the owner command `npm run user:create` (`docs/decisions/0003-auth.md`, `docs/SECURITY.md`). The home page is now behind that login. The import pipeline and the RefAssist feedback PDF importer have landed too: upload PDFs at `/importeren`, read the preview, confirm or undo, and work the "cards missing" list (`docs/IMPORT.md`, `docs/decisions/0006-import-pipeline.md`); the reader has been tested on generated PDFs only, so compare it with your own files using `npm run pdf:check`. The Excel importer has landed on the same pipeline: upload the `.xlsx` at `/importeren/excel`, read the dry-run preview, review partner names, confirm or undo, set discipline and competition on many matches at once at `/wedstrijden/bulkbewerken`, and compare the database with the sheet's `Totaal` values in the verification report (`docs/IMPORT.md`, `docs/decisions/0007-excel-importer.md`); it has been tested on workbooks built in code only, so check the first preview of your own file by eye. Manual match entry has landed: `/wedstrijden/nieuw` is a one-hand phone form (national or international, partner autocomplete, card counters, optional grades per source directly or from the feedback-form items, one grade per international tournament), and matches can be completed or graded later. The match overview has landed: `/wedstrijden` lists every match with filters and sorting held in the address (a "Deleted" filter shows soft-deleted ones), and `/wedstrijden/<id>` shows a match with its revision history, restores an earlier version as a new revision, deletes and puts back. The first part of the statistics has landed: `/statistieken` shows matches per team, scorelines, cards, grades, competitions and colleagues, with filters in the address and every number linking to the matches behind it (statistics 1 to 6 of `docs/STATISTICS.md`). The second part has landed too: pages under `/statistieken/` for item scores, grade trend, calibration, level progression and personal bests, a searchable feedback log, match character, venues and rhythm, coaches, the international overview and feedback completeness, plus a page per colleague (statistics 7 to 21). Management of seasons and competitions has landed: `/seizoenen` (with rollover of competitions into a new season), `/competities` (scope, level, group, archive) and `/teams` and `/locaties` to merge duplicates (`docs/decisions/0008-season-competition-management.md`). The RefAssist saved-page import has landed: upload the saved appointments page at `/importeren/refassist` (`docs/IMPORT.md`, `docs/decisions/0009-refassist-import.md`); it has been tested on generated pages only. It adds a round to a match, statistic 22 (rounds per tournament) and a previewed move of older cup matches at `/competities/splitsen`. Offline support has landed: recently viewed matches and the match form open without a connection, new and edited matches are saved on the device and synced later, and a new app version is offered with a prompt (`docs/decisions/0010-offline.md`); it has been tested in automated Chromium only, not on a phone. A full export has landed: `/exporteren` downloads every table as CSV and JSON with the original files and a manifest, settings shows the date of the last local snapshot, and `npm run restore:verify` checks a backup (`docs/decisions/0012-full-export.md`). Every grade source has a free-text feedback note, with or without a grade, also for a tournament; imported PDF notes can be corrected and are never overwritten without asking (`docs/decisions/0014-feedback-notes.md`). The interface is Dutch throughout, including page addresses (the old English ones redirect) and the output of the commands (`docs/decisions/0013-dutch-urls.md`). Typed feedback and a rule-based summary have landed: `/feedback` records tops, tips and remarks without a grade, turns a tip into a development point shown on the start page, and summarises a season or period from grades, item scores and notes, without any external service (`docs/decisions/0015-feedback-summary-without-external-services.md`). Tournaments have landed: `/toernooien` holds tournaments with days and day notes, the match form links a match to one, the PDF and RefAssist previews propose links, and `/toernooien/voorstellen` does the same for matches imported earlier (`docs/decisions/0016-tournaments.md`). A season report for someone else to read has landed: `/seizoensverslag` shows one season in chosen sections, without quotes or names unless chosen, and prints to A4 or PDF from the browser (`docs/STATISTICS.md`); it has been tested in automated Chromium only. An international tournament's performance report can be uploaded at `/importeren/toernooirapport`: it adds dates, times and scores to the matches from the sheet and the written feedback to every match of that tournament (`docs/decisions/0017-tournament-report-import.md`). The rest is built step by step with Claude Code and the `/implement` skill. Follow `docs/PROMPTS.md` in order. The auth step is the gate for deploying (`docs/decisions/0004-public-routes.md`): set `APP_SECRET`, create the owner with the command in `docs/DEPLOYMENT.md` and log in straight away.

## Stack

TypeScript, SvelteKit 2 (Node adapter), SQLite with Drizzle, PWA via vite-pwa, Vitest and Playwright. Served by Caddy in Docker Compose on a DigitalOcean droplet, DNS by Cloudflare (no proxy), daily snapshots written by the app. Rationale in `docs/decisions/`.

## Repository layout

```
CLAUDE.md                 rules and context for Claude Code (kept short)
README.md                 this file
src/                      SvelteKit app (routes, lib, service worker, hooks)
static/icons/             PWA icons (icon.svg is the source, PNGs are generated)
static/robots.txt         disallows all crawlers
tests/                    unit, integration and e2e (Playwright) tests
drizzle/                  SQL migrations (committed)
Dockerfile                production image (multi-stage, non-root, port 3000)
docs/
  ARCHITECTURE.md         components and request flow
  DATA-MODEL.md           entities, fields, what "kept forever" means in the schema
  SECURITY.md             auth design, threat model, hardening checklist
  FORMS.md                the RefAssist feedback forms and how they are read
  STATISTICS.md           the statistics screen specification
  IMPORT.md               Excel, feedback-PDF, tournament report and RefAssist import design (all built)
  DEPLOYMENT.md           droplet, DNS, start, backups, restore, update, rollback
  PROMPTS.md              starter prompts for Claude Code + /implement
  decisions/              architecture decision records
docker-compose.yml        production stack: app + caddy
Caddyfile                 automatic HTTPS
import/private/           your Excel and RefAssist exports (gitignored)
data/                     SQLite database in development (gitignored)
.claude/settings.json     enables the Workflow tool, protects secrets
.github/workflows/ci.yml  runs checks once the app exists
.github/workflows/image.yml  checks the deploy files and smoke-tests the stack (no deploy)
.github/dependabot.yml    weekly update pull requests
```

## Getting started

1. Create a **private** GitHub repository, then from this folder:
   ```bash
   git init -b main
   git add . && git commit -m "Initial scaffold"
   gh repo create knhb-statistieken --private --source . --push
   ```
2. Install the `/implement` skill (https://github.com/lalutir/implement-skill-claude), make sure `gh auth status` is green, and start a new Claude Code session in this folder. `.claude/settings.json` already sets `CLAUDE_CODE_WORKFLOWS=1`.
3. Put your Excel file in `import/private/` (its layout is already documented in `docs/EXCEL-LAYOUT.md`) (it is gitignored: it contains personal data).
4. Open `docs/PROMPTS.md` and run the prompts in order.
   To work on the app itself: Node 22, then `npm ci`, `npm run dev`; `npm run check`, `npm run lint` and `npm test` must pass (all commands are in `CLAUDE.md`).
5. Before the first deploy, follow `docs/DEPLOYMENT.md` (droplet, DNS only, `.env`, `docker compose up -d --build`).

## Data policy

Data is never deleted: "delete" sets `deleted_at`, edits create revisions, migrations are additive, and the app writes a daily snapshot of the database (the newest 14 kept). Copies off the server are made by hand; droplet backups come on top. A full export (a ZIP with CSV and JSON and the original files, without login secrets) is always available from the app so the data is never locked in; settings shows the date of the last local snapshot and `npm run restore:verify -- <backup.db>` checks a backup. Details: `docs/DATA-MODEL.md` and `docs/DEPLOYMENT.md`.

## License

Private, all rights reserved, unless you decide otherwise.
