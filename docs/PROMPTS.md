# Starter prompts for Claude Code + `/implement`

How to use this file:

- Run the prompts **in order**. Each one builds on the merged result of the previous one.
- `/implement` needs a clean working tree on `main`. Between prompts: review and merge the pull request, then `git switch main && git pull`.
- `/implement` takes everything after it as the idea, verbatim, so the prompts below are written to stand on their own. Flags go at the very start or very end.
- Prompts marked **[plain]** are normal Claude Code messages, not `/implement`: use them when the job is looking at something or deciding, not building.
- Early prompts use `--gate-plan` so you approve the plan before anything is built (choices that are expensive to change later). Use `--stop-before-ship` on the first run if you want to inspect the branch before it is pushed.
- Do not use `--no-claude-md`: the run log is the memory that keeps later sessions consistent.
- Keep your Excel in `import/private/` (gitignored). Never paste personal data into prompts.

Every prompt assumes Claude has read `CLAUDE.md` and the files in `docs/`. If a prompt says "update docs/X", that is part of the deliverable.

---

## 0. Pre-flight (you, once)

```bash
git init -b main && git add . && git commit -m "Initial scaffold"
gh repo create knhb-statistieken --private --source . --push
gh auth status
```
Install the skill from https://github.com/lalutir/implement-skill-claude (`bash install.sh --install-specialists` if you want the specialist skills), start a **new** Claude Code session in this folder, and check that typing `/implement` is offered. `.claude/settings.json` sets `CLAUDE_CODE_WORKFLOWS=1`; restart Claude Code if the Workflow tool is missing.

## 1. Application skeleton

```
/implement --gate-plan Scaffold the application described in README.md, CLAUDE.md and docs/ARCHITECTURE.md: a SvelteKit 2 + TypeScript project with adapter-node, ESLint, Prettier, Vitest and Playwright set up, an npm script for every command listed in CLAUDE.md (check, lint, format, test, test:e2e, db:generate, db:migrate), the folder layout from docs/ARCHITECTURE.md, an unauthenticated GET /healthz that returns only "ok", a Dutch placeholder home page, and a production Dockerfile (multi-stage, node:22 slim, non-root user, listens on 3000, reads DATABASE_PATH, works with the read-only root filesystem and /data volume in deploy/docker-compose.yml). Install the PWA plugin and make the app installable (manifest in Dutch with name "KNHB Statistieken", theme colours, maskable icons generated from a simple original SVG, no KNHB logo) but leave offline behaviour for later. Confirm or change the stack in docs/decisions/0001-stack.md and update CLAUDE.md commands to what really exists. Keep CI in .github/workflows/ci.yml green.
```
Why gated: the stack choice is the one decision that is expensive to reverse.

## 2. Database schema, migrations, and the "never delete" rules

The Excel has already been inspected and your answers are recorded in `docs/EXCEL-LAYOUT.md` (both disciplines in one sheet, grades come from feedback forms scored 1 to 3 or 1 to 5, international `7.4` is a tournament grade). Nothing to do before building.

Then build it:

```
/implement --gate-plan Implement the database layer from docs/DATA-MODEL.md: Drizzle schema and committed SQL migrations for SQLite in WAL mode with foreign keys on, UUID v7 primary keys, created_at/updated_at/deleted_at on every table, CHECK constraints for enums (grade scores between 1 and 10, one match_grade per source per match, cards >= 0), the match and match_grade tables (match_grade keeps form_version, item_scores_json, raw_total and raw_max next to score_10), plus a tournament_grade table (one grade per international tournament and season), where date, teams, venue, competition and discipline are nullable and a missing grade is an absent row (never 0), the match_revision table with a repository function that writes a full snapshot (match plus grades) on every create/edit/soft-delete/restore inside the same transaction, an append-only audit_log (enforced with triggers that reject UPDATE and DELETE), and soft delete helpers so normal queries exclude deleted rows by default. Add a pure function for a match's overall grade (mean of the present grades) and test it against the examples in docs/EXCEL-LAYOUT.md. Add a migration safety test that fails if a migration contains DROP TABLE, DROP COLUMN or DELETE FROM without an explicit "-- allow-destructive: <reason>" comment. Add anonymised seed fixtures for tests (fake partners, two seasons, national and international matches with partial grades). Unit-test revisions, soft delete and the audit-log triggers.
```

## 3. Authentication (secure login for everything)

```
/implement --gate-plan Add authentication as specified in docs/SECURITY.md and docs/decisions/0003-auth.md: login page in Dutch, argon2id passwords, mandatory TOTP with hashed one-time recovery codes and a setup flow after first login, server-side sessions with hashed tokens in a __Host- HttpOnly Secure SameSite=Lax cookie, rotation on login, idle and absolute expiry, a settings page that lists and revokes sessions, per-IP and per-account login rate limiting with backoff reading the client IP from X-Forwarded-For, audit_log entries for every login, failure, logout and TOTP change, logout, and an owner-creation CLI "npm run user:create -- <email>" that prompts for the password (there must be no public registration route). Enforce auth in hooks.server.ts for every request with an explicit allow-list (login, logout, /healthz, manifest, icons, service worker, static assets) so new routes are protected by default. Set the Content-Security-Policy in SvelteKit (nonce/hash based, no unsafe-inline or unsafe-eval) plus CSRF protection. Tests: an automated test that enumerates every route in the app and asserts it redirects or returns 401 without a session; brute-force lockout; cookie flags; session fixation; TOTP replay rejected; expired session rejected.
```

## 4. Feedback PDF import (first: creates the matches)

First hand Claude a handful of your real PDFs, including an old one with the 1 to 3 scale and one outdoor form, for a parser sanity check (keep them in `import/private/`, never commit them), and, ideally, one old 1 to 3 form and one outdoor form:

```
[plain] Look at the PDFs in import/private/ and docs/FORMS.md. For each PDF, extract the header fields and the selected option per scored item (the bold option in each BEOORDELING block), compute the item scores and the 10-scale grade, and print a table. Tell me where this differs from docs/FORMS.md (old forms, outdoor wording, partner form) and update docs/FORMS.md. Do not write app code.
```

Then:

```
/implement Build the RefAssist feedback-PDF importer, including the shared import pipeline (parse, normalise, match, preview, confirm, write, undo, import_run and import_row keeping raw rows forever), described in docs/FORMS.md and docs/IMPORT.md as a source in the shared import pipeline: upload one or many PDFs (also usable from a phone), hash and store each original as an attachment, parse header fields and the selected option per item from the text layer (bold font marks the selected option), compute item scores and the 10-scale grade per docs/FORMS.md, identify or create the match from start time and both teams, attach one match_grade per form (self, partner, coach, home team, away team) with item scores, toelichting, submitted_at and author, derive discipline indoor from a "Hal" venue, leave cards unknown (null), not 0, since the PDFs do not contain them, and add a "cards missing" worklist for matches whose card counts are unknown, resolve people (partner, coach) via the alias review screen, and show a dry-run preview with per-file status. Re-uploading the same PDF changes nothing. Offer to link a new PDF to an existing Excel-imported match using season, partner and grade as hints, always with confirmation, and show a difference when grades disagree. Unreadable or unknown PDFs are reported, never half-imported. Tests use synthetic anonymised PDFs generated in code (no real files, no real names).
```

## 4b. Excel import (after the PDFs: adds cards, verifies grades)

```
/implement Build the Excel importer described in docs/IMPORT.md for the real layout in docs/EXCEL-LAYOUT.md. Reuse the shared import pipeline from the feedback-PDF importer (import_run and import_row keep the raw rows forever). The Excel parser reads both cached values and formulas from the sheets "Nationaal" and "Internationaal": season rows (e.g. 2024/2025) in column A switch the current season, match rows become matches with their cards, partner (Collega2), and one match_grade row per non-empty grade column (Zelf, Collega, Scheidsrechterscoach, Thuisploeg, Uitploeg), keeping form data (item scores, raw total and max, form version) parsed from formulas like =9/1.2, =16/2 or =(3+4+4+3)/2 as described in docs/IMPORT.md and docs/DATA-MODEL.md; empty cells create no grade; an international Cijfer typed identically on all rows of one competition and season becomes a single tournament_grade; international rows also fill home_country, away_country, competition and category. The sheet is imported after the PDFs: first match each Excel row to an existing PDF-created match (same season, partner name equals the other umpire, and the self/partner/coach/team grades agree) and only add cards and flag grade differences; rows without a match create new matches without date or teams. Partner names go through person alias resolution with a review screen for new or near-duplicate names (typos, spacing, trailing spaces). Add an import page (Dutch UI) to upload an .xlsx and see a dry-run preview with counts of new/updated/unchanged/failed and every row needing a decision before anything is written. Re-running the same file must create zero changes (test it), appending rows must create only the new ones, and a changed grade must produce an update with a match_revision. Add a bulk-edit screen to set discipline (outdoor/indoor) and competition on many selected matches at once, since the sheet has neither. An import run must be undoable by soft-deleting what it created. Add a verification report that recomputes match count, card totals, per-source averages and partner frequencies from the database and compares them with the "Totaal" sheets, listing the known exception in docs/EXCEL-LAYOUT.md (the hard-coded AVERAGE range in "Totaal nationaal"). Use only anonymised fixtures built in code for tests; never commit a real spreadsheet.
```

After merging, run it once for real against your own file via the UI on your machine, then compare the verification report with the sheet.

## 5. Add a match, fast (the main flow)

```
/implement Build the "new match" flow, optimised for one-handed phone use right after a game and doable in under 30 seconds: Dutch UI, large touch targets, a single scrolling form with sensible defaults (current season, last used scope and discipline), fields for national vs international, date, competition, category, teams or countries, partner umpire (autocomplete with inline create), card counters with plus/minus buttons, optional score, notes, and a "save and add another" button. Grades are optional per source (self, partner, umpire coach, home team, away team): show them in a collapsible section, accept either the 1 to 10 grade directly or the feedback-form item scores with the item names from docs/FORMS.md (self and partner forms 4 items, coach 5 items, team forms 3 items, each scored 1 to 5 with the five option texts shown as the choices) with the 10-scale grade computed live as sum / (items x 5) x 10 and shown next to the inputs. For international matches, the grade is entered once per tournament, not per match. A grade can be added to an existing match later, since feedback often arrives days after the game, and a match can start as "scheduled" and be completed afterwards. Client-side generate the match UUID so a retry never duplicates. Validate on the server with the same schema, show errors next to the field, keep everything accessible (WCAG 2.2 AA). Add Playwright tests for the main path at a 390x844 viewport.
```

## 6. Match list, detail, edit, history

```
/implement Add the match overview and detail pages: a filterable, sortable list (season, discipline, competition, scope national/district, team, venue, partner, role, status) with URL-based filters so views can be bookmarked, a compact mobile layout and a denser desktop table, a detail page showing the full revision history with a diff between revisions and a "restore this version" action (which creates a new revision rather than rewriting history), edit, soft delete and restore of deleted matches via a "Deleted" filter. Nothing is ever physically deleted. Test revisions, restore, and that deleted rows never appear in the default list or statistics.
```

## 7. Statistics

Implement in two steps so each PR stays reviewable.

```
/implement --gate-plan Build the statistics section from docs/STATISTICS.md, part 1: the six statistics the owner asked for (matches per exact team with club roll-up toggle, scoreline frequency as played and normalised with a heatmap, cards totals and per match, average grades overall and per source, matches per competition without poule, matches per colleague) plus the global filters (season, discipline, scope, class level, date range, in the URL), the "based on X of Y matches" coverage indicator, clickable numbers that open the filtered match list, and a text table next to every chart. Put each aggregation in a pure function under src/lib/server/stats/ with a hand-computed fixture test that documents the expected numbers. Averages ignore missing grades, unknown cards are not zero, deleted matches are excluded.
```

```
/implement Build the statistics section from docs/STATISTICS.md, part 2: statistics 7 to 21 (item scores with radar chart, grade trend with a marker at the form-version change, calibration gap, level progression, personal bests, searchable feedback log, team feedback versus result, goals and match character, venues, load and rhythm, teams meeting again, coaches, colleague detail page, feedback completeness worklist, international overview). Skip any the owner struck out in docs/STATISTICS.md. Same rules as part 1: pure functions, fixture tests with documented expected numbers, filters, coverage indicator, clickable numbers, accessible chart plus table.
```

## 8. Competitions, seasons and national competitions

```
/implement Add management of seasons and competitions: create/edit competitions with discipline (outdoor/indoor), scope (national/district/other), level and age/gender group, season rollover (copy last season's competitions into a new season as a starting point), merge duplicate teams and venues (keeping aliases and re-pointing matches with a revision per changed match), and archive (never delete) competitions. Make sure the 'national' scope works end to end in forms, filters and statistics, because the national competitions currently exist only in RefAssist.
```

## 9. RefAssist import  **[plain first]**

```
[plain] I want to get my national-competition appointments out of RefAssist and into this app. RefAssist has no API that I know of. Read docs/IMPORT.md. Ask me which screens in RefAssist list my matches, and whether any of them offers an export (Excel, CSV, PDF, iCal) or a calendar feed. I will give you a sample file or a pasted sample with names anonymised. Based on that, propose the most robust route and update docs/IMPORT.md. Do not write any code that stores my RefAssist password or logs in on my behalf.
```

Then, depending on the route you choose:

```
/implement --gate-plan Implement the RefAssist importer as decided in docs/IMPORT.md, as a new parser feeding the shared import pipeline with source "refassist" and RefAssist's match number as external_id when available. Because the feedback PDFs already give date, teams, class, poule and venue for matches that have a form, this importer mainly adds appointments that have no form yet (e.g. upcoming matches) and the national competitions list. Matches that already exist from the Excel import or manual entry must be matched by natural key (date, teams, competition) and merged field by field with a preview and per-row decision, never duplicated. Add the import UI (file upload or paste box, depending on the decided route), fixtures built from the anonymised sample, an idempotency test, and a test for the merge case.
```

## 10. Offline-first and PWA polish

```
/implement Make the app work in sports halls with bad reception: a service worker (vite-pwa) that caches the app shell and recently viewed lists for offline reading, an IndexedDB outbox so a new or edited match is saved locally with its client-generated UUID and synced automatically when the connection returns (idempotent on the server, one retry strategy with backoff), clear UI for "saved on this device, waiting to sync" and for sync errors, an update prompt when a new app version is available, and correct behaviour when the session expired while offline (keep the outbox, ask to log in, then sync). Never cache authenticated API responses in a way that survives logout: clear caches and the outbox warning on logout. Playwright tests with the network switched off and on. Lighthouse PWA and accessibility checks pass in CI where feasible.
```

## 11. Production deployment

```
/implement --gate-plan Make the repo deployable following docs/DEPLOYMENT.md and the files in deploy/: verify the Dockerfile and deploy/docker-compose.yml work together (read-only root filesystem, non-root user, /data volume, healthcheck on /healthz), a one-command local production smoke test (docker compose up with a self-signed certificate in place of the Cloudflare origin certificate), make the Caddyfile and docker-compose.yml consistent with the app's real paths and ports, ensure there is exactly one Content-Security-Policy source, add robots.txt disallowing everything, and add a GitHub Actions workflow that builds the image on every push to main and runs the checks (do not deploy from CI yet). Update docs/DEPLOYMENT.md with anything that turned out different. Do not put secrets anywhere.
```

Then follow `docs/DEPLOYMENT.md` yourself (droplet, DNS only record, `.env`, `docker compose up -d --build`). The prompt above is history: the deploy files have since moved to the repo root (ADR 0011).

## 12. Backups, export and the restore drill

```
/implement Add the "data lives forever" safety net inside the app: a full export page that streams a ZIP with one CSV per table (including soft-deleted rows, revisions and import rows) plus one JSON file with everything and a manifest with row counts and a SHA-256 per file, an audit_log entry for every export, a health indicator in settings that shows the date of the last local snapshot (read from files/metrics, never from the network), and a script "npm run restore:verify -- <backup.db>" that opens a backup read-only, runs PRAGMA integrity_check and compares row counts with the live database. Document the restore drill result format in docs/DEPLOYMENT.md.
```

Then actually run the restore drill and write the date in `docs/DEPLOYMENT.md`.

## 13. Hardening and review pass

```
/implement --specialists=security,ui-ux,devops Review the whole application against docs/SECURITY.md and its hardening checklist. Fix what is wrong and add a test for each fix: headers and CSP, cookie flags, route enumeration, rate limits behind Caddy, dependency audit, Docker image (user, capabilities, read-only filesystem), error pages that leak nothing, noindex everywhere, and Dutch copy and accessibility of the login, TOTP and main match flows. Report anything that cannot be verified without the real server instead of claiming it is fine.
```

## 14. Fully Dutch application (first, so later features follow the rule)

```
/implement --gate-plan Make the application fully Dutch for the person using it, while all code, identifiers, database names, comments, commit messages and docs stay English. Audit every page and every path that can produce text or a name the user sees: strings not yet in src/lib/i18n/nl.ts, enum values shown raw, validation and import error messages, SvelteKit and server fallback errors that are still English (see docs/SECURITY.md, known limits), aria labels and page titles, the offline page, the PWA manifest, date and number formats (nl-NL, Europe/Amsterdam), downloaded file names, and the messages and prompts of the owner CLI commands (command names and flags stay English). Page URLs and visible query parameters become Dutch too (for example /wedstrijden instead of /matches), with permanent redirects from the old URLs so bookmarks and stored offline pages keep working; /api, /healthz, static assets and the service worker keep their paths. Define the URL names in one place, update the public-route allow-list and its ADR, the service worker cache rules, the Caddy and smoke checks and the tests. Database values, export table and column names and the JSON export stay English. Add a test that fails when a Svelte component contains hard-coded user-facing text, and add the rule to the Conventions in CLAUDE.md.
```

Why first and gated: renaming URLs touches routing, offline caching and many tests, and every feature below should start from the Dutch names. If you only want the texts translated, delete the sentence about URLs before running it.

## 15. Feedback notes per grade source

PDF imports already store the form's "toelichting" per grade, and the feedback log (statistic 12) shows it. What is missing is typing and editing notes yourself.

```
/implement Add free-text feedback notes per grade source (self, partner, umpire coach, home team, away team). In the new and edit match form every grade source gets an optional multi-line note, usable after the game on a phone and also without a grade (decide in the plan how to store a note without a grade; a missing grade stays absent, never 0, and existing data is only added to). Notes imported from feedback PDFs are shown with their author and date and can be corrected by hand, with the original text kept in the revision history; a later re-import never overwrites a hand-edited note without showing the difference and asking. The international tournament grade gets the same optional note. Notes are part of match revisions, the diff and restore on the detail page, the offline outbox, the full export, the restore check and the searchable feedback log. Line breaks are preserved, text is always rendered escaped, and it is never written to logs.
```

## 16. Automated and manual feedback

Assumption: "automated" means the app writes a feedback summary from your own data, without an external AI service, and "manual" means feedback you record yourself that is not on a RefAssist form. If you meant something else (for example fetching feedback forms from your mail automatically), change this prompt first.

```
/implement --gate-plan Add automated and manual feedback. Manual: I can record a feedback entry that is not on a grade form (verbal feedback after a match, my own reflection, a remark from a coach or colleague), with a date, who it came from, a type (top, tip or remark), optionally a form item (Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid, Samenwerken, Positionering) and optionally a match, without a grade. I can turn a tip into a development point with a status (open, working on it, done) and see the open points on the home page. Automated: a feedback summary per season and per chosen period, computed by deterministic rules in pure functions from grades, item scores and notes: strongest and weakest items, change against the previous period, differences between my own grade and the others, coverage (on how many forms it is based) and the recent tips and tops quoted with source and date. It never invents advice, says when there is too little data, and links every statement to the matches behind it. No external AI or network service, because feedback contains other people's names and comments; record that in an ADR. Manual and automated feedback are clearly labelled and shown together on one page. Entries are soft-deleted only, keep their history, and are part of the export and the restore check. Fixture tests with hand-computed expected results.
```

## 17. Tournaments and tournament days

```
/implement --gate-plan Add tournaments and tournament days. A tournament is a named event (national championship weekend, pool phase, halve finals and finals, international tournament, youth tournament day) with a season, discipline, scope, venue and one or more days; a day groups the matches played on it and has its own optional notes. Extract them from the feedback PDFs as well: use the Klasse text (for example "Poulefase", "Halve Finales", "NK ..."), the extra officials on the people block (Bondgedelegeerde, Locatieleiding), and several matches on one date at one venue, and also use the RefAssist tournament cards that are now skipped for the tournament name and date range. Read docs/FORMS.md and docs/IMPORT.md ("Competition and round") and check what the existing parser already keeps. Extraction only proposes: the import preview shows the suggested tournament and day per match and I confirm or change it. Offer the same preview once for matches already imported, using the stored originals or import rows, with a match_revision for every match it changes. I can also create and edit a tournament by hand, add matches to it from the match form, and see a tournament page with its days, matches, rounds, cards, partners, grades and feedback. Keep the existing international tournament grade and round field working: link them, do not replace or rewrite them, and count a tournament grade once. Migrations are additive only, nothing is hard-deleted, imports stay idempotent and undoable, and tests use generated PDFs and pages with fictional names.
```

Before running it, it helps to put the PDFs of one tournament weekend in `import/private/` and check them with `npm run pdf:check -- <folder>`.

## 18. Season report for the district umpire coordinator

```
/implement Add a season report for the district umpire coordinator: a Dutch print view for a chosen season (and optionally discipline or date range) that prints cleanly to A4 and "save as PDF" from the browser, using a print stylesheet and no new PDF library. Contents: period and coverage, number of matches by discipline, level and competition, tournaments and tournament days, average grade overall, per source and per item with the trend against the previous season, cards, development points and the feedback summary. Before printing I choose which sections to include and whether to include quoted feedback and names; names of colleagues, coaches and teams' comment authors are left out by default. Reuse the existing statistics functions so the numbers match the statistics pages, never count a missing grade or unknown cards as zero, exclude deleted matches, and state "based on X of Y matches" where data is incomplete. No KNHB logo or branding, a line saying the report is my own unofficial record, behind the login with no public or shareable link. Charts have a text table. Test the numbers against a hand-computed fixture and test the print layout with Playwright.
```

## 19. Ideas for later (each is one `/implement`)

- Passkeys (WebAuthn) as an alternative to TOTP.
- Auto-deploy from GitHub Actions over SSH with a pre-deploy snapshot.

## Tips

- If a run ends `escalated`, read its audit trail in `.claude/runs/<slug>/` before retrying; a loop that hit its cap will hit it again with the same idea. Narrow the idea instead.
- Keep each idea to one feature. Long ideas that bundle several features make the plan judges score lower and the PR harder to review.
- After each merge, skim the new `## /implement run log` entry in `CLAUDE.md`: its "not verified" section is your to-do list.
