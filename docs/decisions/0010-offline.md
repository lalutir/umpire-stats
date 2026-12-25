# 0010. Offline: stored pages, an outbox on the device and one sync endpoint

Status: accepted

## Context

Sports halls have bad reception. A match must be enterable and recent pages readable without a connection, without weakening the login (CLAUDE.md rule 2) and without ever losing or overwriting data silently (rule 1). SvelteKit renders the pages on the server, and the app is used by one person.

## Decision

### Navigation is a full page load

`<body data-sveltekit-reload>` in `src/app.html`: every link loads a document, so what the worker stored is what opens offline. There is no second cache for `__data.json`. Elements that need client-side navigation opt out with `data-sveltekit-reload="false"` (the club toggle in the statistics).

### The service worker

Hand-written (`src/service-worker.ts`, logic in `src/lib/pwa/worker.ts`), no workbox. Two caches per build:

- `assets-<version>`: the built files and icons, all public, stored at install. Built files are served from any cache first, so a page stored from a newer build still works.
- `pages-<version>`: HTML of `/`, `/wedstrijden` (with its filters), `/wedstrijden/nieuw`, `/wedstrijden/<id>` and `/wedstrijden/<id>/bewerken`, at most 50 (the first three, without filters, are never trimmed). Only a complete 200 HTML response is stored; never a redirect, an error, a page with a one-off notice, or anything under `/api`.

A navigation asks the network first and falls back to the stored page without a connection, on a server error or after 3 seconds. A page that is not stored gets a Dutch "no connection" page, built in the worker without inline script or style. The server sends `Cache-Control: no-store` on authenticated responses; storing these pages deliberately overrides that.

The stored pages hold personal data. They are deleted by the logout button and whenever the server answers for `/inloggen` (also after an expired or revoked session), never when the server cannot be reached.

The app asks the worker to store the start page, the match list, the new-match form and the page in view (`warm` message), and stores a match again after it was synced.

Pages are stored under their Dutch addresses (ADR 0013); at install a page stored under an old English one is fetched again under the Dutch one, and an old bookmark finds it offline. Outbox records hold field names, not addresses, so they need no change.

A new version waits. The update prompt activates it on the owner's click (never while offline); at install it fetches the stored pages again, so they survive the update.

### The outbox

IndexedDB database `knhb-outbox`, one record per match, keyed by the client-made UUID v7: the form's values, the set of fields the owner filled in or changed, the account and the state. The match form always saves there first, then sends. Without IndexedDB (or JavaScript) the form posts as before.

A record is removed only when the server confirmed it. "Remove from this device" marks it discarded and keeps it. Logout warns when something is waiting and keeps the outbox; only the same account's session sends it.

### Sync

`POST /api/outbox` (`src/lib/server/matches/sync.ts`), behind the default-deny guard with its Origin and `X-Requested-With: fetch` rules, zod-validated. It reuses the form's parser and `saveNewMatch`/`saveEdit`, so every applied change writes a `match_revision`.

- The match id is the idempotency key. A new record for a missing match creates it; anything for a stored match overwrites only the touched fields (a grade's inputs as one group). Delivering a record twice writes nothing the second time.
- A deleted match is never restored: 409.

The app sends at start, when the connection returns, when it becomes visible, on the button and on a timer. One retry strategy: network errors, timeouts (10 s), 408, 429, 5xx and unrecognised answers back off exponentially from 2 seconds to 5 minutes. 400, 403, 409 and 413 are shown as an error and wait for the owner. 401 stops the run and asks to log in; everything is kept. A request that gets no answer (no connection or timeout) also ends the run, so a save never waits out one timeout per queued match; the others stay due and the timer sends them.

## Consequences and known limitations

- Last write wins per field (ARCHITECTURE.md). The stale-page refusal of the plain form does not apply to the outbox: a queued or replayed edit can overwrite a later change to a field it touched. The earlier state stays in `match_revision`.
- The data on the device (stored pages and outbox) is not encrypted. It is protected by the device's lock.
- Logging out offline deletes the stored pages but cannot end the server session; the app says so.
- Only the new-match and edit forms are queued. Other forms need a connection, and submitting one offline shows the browser's error page.
- Sync runs only while the app is open (no Background Sync).
- The browser may evict IndexedDB when space runs out; the app asks for persistent storage once.
- Pages viewed between the install and the activation of a new version are not carried over.
- Records of another account on the same device are neither shown nor sent.
- Lighthouse no longer has a PWA category. Installability is checked in Playwright (Chromium), accessibility with axe there and Lighthouse on `/inloggen` in CI. Screen readers, real phones and other browsers are not covered by tests.
