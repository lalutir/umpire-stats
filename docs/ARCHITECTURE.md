# Architecture

## Overview

```
Phone / laptop (PWA, service worker, IndexedDB queue)
        |  HTTPS (Let's Encrypt)
DigitalOcean droplet (DNS in Cloudflare, "DNS only"; Docker publishes Caddy's 80 and 443)
   Caddy  ->  SvelteKit app (Node, :3000)  ->  SQLite (WAL) on Docker volume /data
                                                    |
                                       daily snapshots in /data/backups
```

One deployable app, one database file, no external services at runtime. That is deliberate: a single-user stats app should be boring and cheap to keep alive for decades.

## Components

| Component | Responsibility |
| --- | --- |
| SvelteKit app | Pages, form actions, JSON endpoints, auth hooks, importers, statistics queries |
| SQLite + Drizzle | Source of truth. Migrations in `drizzle/` are SQL files, committed |
| Service worker | App shell cache, offline reads of recently viewed pages (the queue of offline writes lives in the page, in IndexedDB) |
| Caddy | TLS with its own Let's Encrypt certificate, compression, security headers, reverse proxy |
| Backups | The app writes a daily snapshot and a copy before a migration; `backup.js` backs up and restores (ADR 0011), `restore-verify.js` checks a backup. The off-site copy is made by hand |
| Cloudflare | DNS for `lalutir.com` only, no proxy |

## Layout of the app (target)

```
src/
  lib/
    match-form.ts    the match form's zod schema, shared by browser and server
    feedback-items.ts  grade sources, form items and the 10-scale arithmetic
    server/
      db/            schema.ts (drizzle-kit entry), checks.ts, client.ts (openDatabase, migrateDatabase),
                     matches.ts + match-queries.ts (repository), revisions.ts, soft-delete.ts, path.ts,
                     snapshot.ts (consistent copies, also before a migration),
                     feedback-entries.ts (typed feedback and development points),
                     bulk-edit.ts (discipline and competition on many matches in one transaction),
                     match-list.ts (the filtered, sorted match overview),
                     seasons.ts, competitions.ts and merge.ts (management of seasons, competitions and
                     duplicate teams and venues),
                     tournaments.ts and tournament-link.ts (tournaments, days and the link of a match)
      auth/          guard.ts (allow-list, classify) + handle.ts (the one default-deny hook), sessions, password
                     hashing, TOTP, recovery codes, rate limiting from audit_log, login/enrolment flows,
                     cli.ts (owner creation; relative imports only so the CLI runs outside Vite)
      import/        shared pipeline: runs.ts (upload, preview, confirm, discard, undo), execute.ts (match, names,
                     grades; one function serves preview and write), entities.ts, decisions.ts, storage.ts, types.ts;
                     pdf/ (extract, layout, forms, parse, normalise) for the feedback PDFs; xlsx/ (zip, read: bounded
                     reader for an uploaded workbook) and excel/ (grades, sheet, link, compare, plan, tournament,
                     ledger, execute, lifecycle, verify) for the owner's sheet; refassist/ (parse, execute, ledger, lifecycle)
                     for the saved appointments page; report/ (parse, link, execute, lifecycle) for a tournament
                     performance report (ADR 0017); competition-split.ts for cup rounds
      matches/       the match form: save.ts (create and edit in one transaction), form-data.ts
                     (defaults, suggestions, values of a stored match), history.ts (readable revision diffs),
                     note-meta.ts (author and date line of a note)
      tournaments/   suggest.ts (pure proposals), apply.ts (writes decided links), backfill.ts,
                     summary.ts and form-choices.ts for the pages (ADR 0016)
      stats/         pure aggregations, one file per statistic, plus filters.ts (the predicates the
                     drill-down shares), class-level.ts, common.ts and types.ts; db/stats-facts.ts
                     loads the facts and db/stats-selection.ts applies the filters for the pages
      backup.ts, restore.ts, backup-cli.ts  daily snapshots, restore and the operator commands
      restore-verify-cli.ts  checks a backup against the live database, read-only
      export/        the full export: export.ts (ZIP of every table), zip.ts, csv.ts (ADR 0012)
      manage.ts, merge-page.ts  what the management routes share
    competition-form.ts  zod schemas of the management forms
    feedback-form.ts     zod schema of the typed feedback form
    tournament-form.ts   zod schemas of the tournament forms
    stats-query.ts, stats-links.ts  the statistics query string and the links behind each number
    urls.ts          every Dutch address, query name and action name (ADR 0013)
    i18n/nl.ts
    components/
  routes/
    login/ logout/ setup/totp/
    (app)/           everything behind auth
      matches/ (list, new, [id], [id]/edit, cards-missing, bulk) seasons/ competitions/ teams/ venues/ tournaments/ stats/ settings/ feedback/ (summary and typed entries, new, [id]) report/ (printable season report,
                     built by stats/report.ts; components/report/)
      export/ (page and POST download of the full export)
      import/ (PDF upload, excel/ upload, run page and report, refassist/ and report/ upload and run page)
    api/             only what the PWA sync needs (outbox)
  hooks.ts           reroute: a Dutch address to its English route folder
  hooks.server.ts    init (config, migrations) and the default-deny handle
static/              icons (generated from static/icons/icon.svg) and robots.txt; the manifest source is src/lib/pwa/manifest.ts
scripts/             create-user, backup, restore-verify, build-cli, check-pdfs and smoke.mjs (`npm run smoke`, see DEPLOYMENT.md)
docker-compose.yml, Caddyfile  the production stack; .github/workflows/image.yml checks and smoke-tests it
tests/               unit, integration, e2e
```

## Offline model

Reading: the service worker stores the app files and a few recently viewed pages (start, match list, match and edit pages, new-match form); they are deleted at logout. Writing: a new or edited match is saved to an IndexedDB outbox under its client-generated UUID and sent to `POST /api/outbox`, which treats the UUID as an idempotency key, so a retried sync never duplicates. Conflicts: last write wins per field, only for fields the owner changed, and the previous state is always kept in `match_revision`, so nothing is ever lost. Every link is a full page load (`data-sveltekit-reload`). Rules and limitations: `docs/decisions/0010-offline.md`.

## Cross-cutting rules

- Auth check in `hooks.server.ts` for every request, default-deny; exact allow-list for `/inloggen`, `/uitloggen` (POST), `/healthz`, `/robots.txt`, manifest, icons, service worker and the built assets (see `docs/decisions/0004-public-routes.md`). A route-enumeration test fails when a new route is neither allow-listed nor rejected.
- All input validated with a schema (zod) at the boundary; output encoded by the framework; the strict CSP is set by the app (`kit.csp`, nonce mode), not by Caddy.
- Pending migrations are applied once when the server starts (the `init` hook, and the owner CLI); a failing migration stops the server.
- Time: store UTC instants plus the Europe/Amsterdam local date; display in Amsterdam time.
- Money: integer cents.
- Statistics are pure functions over query results so they are unit-testable with fixtures.
