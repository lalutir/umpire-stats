# Architecture

## Overview

```
Phone / laptop (PWA, service worker, IndexedDB queue)
        |  HTTPS
Cloudflare (DNS, proxy, WAF, TLS to visitor)
        |  HTTPS, Full (strict), Origin CA certificate
DigitalOcean droplet (cloud firewall: 443 only from Cloudflare IPs)
   Caddy  ->  SvelteKit app (Node, :3000)  ->  SQLite (WAL) on Docker volume /data
                                                    ^
                                   Litestream -------+--> DigitalOcean Spaces (versioned bucket)
```

One deployable app, one database file, no external services at runtime except the backup bucket. That is deliberate: a single-user stats app should be boring and cheap to keep alive for decades.

## Components

| Component | Responsibility |
| --- | --- |
| SvelteKit app | Pages, form actions, JSON endpoints, auth hooks, importers, statistics queries |
| SQLite + Drizzle | Source of truth. Migrations in `drizzle/` are SQL files, committed |
| Service worker | App shell cache, offline reads of recently viewed data, queue of offline writes |
| Caddy | TLS termination with the Cloudflare Origin certificate, compression, security headers, reverse proxy |
| Litestream | Continuous WAL replication to Spaces, point-in-time restore |
| Cloudflare | DNS for `lalutir.com`, proxy, DDoS/WAF, "Always use HTTPS" |

## Layout of the app (target)

```
src/
  lib/
    server/
      db/            schema.ts (drizzle-kit entry), checks.ts, client.ts (openDatabase, migrateDatabase),
                     matches.ts + match-queries.ts (repository), revisions.ts, soft-delete.ts, path.ts
      auth/          sessions, password hashing, TOTP, rate limiting
      import/        excel.ts, refassist.ts, shared pipeline
      stats/         pure query/aggregation functions, one file per report
    i18n/nl.ts
    components/
  routes/
    login/ logout/
    (app)/           everything behind auth
      matches/ competitions/ teams/ venues/ stats/ import/ settings/
    api/             only what the PWA sync needs
  hooks.server.ts    session check for every request
static/              icons (generated from static/icons/icon.svg); the manifest source is src/lib/pwa/manifest.ts
tests/               unit, integration, e2e
```

## Offline model

Reading: the service worker caches the app shell and the last-viewed lists. Writing: a new or edited match is saved to an IndexedDB outbox with a client-generated UUID, then synced when online. The server treats the client UUID as an idempotency key, so a retried sync never duplicates. Conflicts: last write wins per field, but the previous state is always kept in `match_revision`, so nothing is ever lost. Offline support is built in its own step (see `PROMPTS.md`); the data model supports it from day one (UUID keys, `updated_at`, revisions).

## Cross-cutting rules

- Auth check in `hooks.server.ts` for every request; allow-list for `/login`, `/healthz`, manifest, icons, service worker (see `docs/decisions/0004-public-routes.md`).
- All input validated with a schema at the boundary; output encoded by the framework; strict CSP set by Caddy or the app (one place only).
- Time: store UTC instants plus the Europe/Amsterdam local date; display in Amsterdam time.
- Money: integer cents.
- Statistics are pure functions over query results so they are unit-testable with fixtures.
