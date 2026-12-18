# 0004. Public routes

Status: accepted

## Context

CLAUDE.md rule 2: everything is behind login, and opting a route out needs an ADR. A few things cannot sit behind the session check:

- the Docker healthcheck and external uptime monitors must reach the app without a session;
- the browser fetches the manifest, icons and service worker without credentials when installing a PWA;
- the login page itself, and the static JavaScript and CSS it needs.

## Decision

The auth guard in `src/hooks.server.ts` (added by the auth step) allows exactly these paths without a session. Everything else, including every new route, requires one.

| Path | Why |
| --- | --- |
| `/healthz` | Returns the text `ok` and nothing else: no version, no database state, no cookies. Used by `deploy/docker-compose.yml` and uptime checks. |
| `/manifest.webmanifest` | Web app manifest, fetched without credentials. Contains only the app name, colours and icon paths. |
| `/icons/` | PNG and SVG icons from `static/icons/`. |
| `/service-worker.js` | Browsers fetch the worker script without cookies when installing and updating it. It contains no data (it has no caching at all in the scaffold). |
| `/_app/` | Built JavaScript and CSS assets. |
| `/login` | Added by the auth step, with logout handled behind the session. |

Anything added to this list later needs a new ADR or an amendment to this one.

### Interim exception until the auth step

The scaffold has no auth yet, so its placeholder home page (`src/routes/(app)/+page.svelte`) is publicly readable. It contains only static Dutch text, no data. It lives inside the `(app)` route group so that the auth guard covers it automatically once it exists. **Do not deploy the scaffold before the auth step has merged.**

## Consequences

Public surface is small and carries no personal data. Because `/healthz` returns a fixed string, it cannot be used to probe the database or deployment. The auth step must include a test that enumerates all routes and asserts that everything outside this list rejects unauthenticated requests (already part of the auth prompt in `docs/PROMPTS.md`).
