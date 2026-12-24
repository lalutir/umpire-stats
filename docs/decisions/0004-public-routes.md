# 0004. Public routes

Status: accepted

## Context

CLAUDE.md rule 2: everything is behind login, and opting a route out needs an ADR. A few things cannot sit behind the session check:

- the Docker healthcheck and external uptime monitors must reach the app without a session;
- the browser fetches the manifest, icons and service worker without credentials when installing a PWA;
- the login page itself, the logout endpoint, and the static JavaScript and CSS they need.

## Decision

The auth guard (`createHandle` in `src/lib/server/auth/handle.ts`, wired up in `src/hooks.server.ts`) is default deny: it lets exactly these paths through without a full session. Everything else, including every new route, requires one. Matching is exact; case variants, trailing slashes, percent-encoded look-alikes and extra segments are not public (`classify` in `src/lib/server/auth/guard.ts`, with `PUBLIC_PATHS` mirroring this table; a test keeps the two in sync).

| Path | Why |
| --- | --- |
| `/healthz` | Returns the text `ok` and nothing else: no version, no database state, no cookies. Used by `deploy/docker-compose.yml` and uptime checks. The guard resolves it without touching the cookie, the database or the client address. |
| `/robots.txt` | Amendment (deploy step): crawlers fetch it without a session. It disallows everything (`User-agent: *`, `Disallow: /`) and holds nothing else. |
| `/manifest.webmanifest` | Web app manifest, fetched without credentials. Contains only the app name, colours and icon paths. |
| `/icons/` | PNG and SVG icons from `static/icons/`: one file name per path (`/icons/<name>`), no sub-folders. |
| `/service-worker.js` | Browsers fetch the worker script without cookies when installing and updating it. The script contains no data. What it stores on the device, including pages behind the login, is ruled by ADR 0010. |
| `/_app/` | Built JavaScript and CSS assets. |
| `/login` | The login page and its two form actions: password, then the second factor (TOTP or recovery code). Served to anyone; the page itself looks at the session to decide which step to show and redirects a fully logged-in visitor away. |
| `/logout` | `POST` only, in any session state, including a half-authenticated one (pending the second factor, or pending TOTP setup). Idempotent: it revokes the session behind the cookie if there is one and always redirects to `/login`. `GET /logout` is not public and does nothing. |

Two things are deliberately **not** on the list:

- `/setup/totp` (forced TOTP setup after the first password login) needs a session. The guard lets a session in the "password accepted, TOTP not set up yet" state reach this page, `/login` and `/logout`, and nothing else.
- There is no registration, sign-up or password-reset route. The owner account is created from the command line (`npm run user:create`, see `docs/DEPLOYMENT.md`).

Anything added to this list later needs a new ADR or an amendment to this one.

### Static files bypass the guard

adapter-node serves `static/` and `/_app/` (the built client) before SvelteKit's `handle` runs, so the guard never sees those requests. Consequence: **`static/` may only hold public files**. Today that is `static/icons/` and `static/robots.txt` and nothing else (a test pins it). Never put a file with personal data, an export or a backup under `static/`.

## Consequences

Public surface is small and carries no personal data. Because `/healthz` returns a fixed string and the guard does not look at the session for it, it cannot be used to probe the database or deployment. A test enumerates every route under `src/routes` (plus unknown, `//double-slash` and `/api` paths) for GET, POST, PUT, PATCH and DELETE through the real guard, and fails if a route is neither on this list nor rejected without a session (HTML navigation: 303 to `/login`; anything else: 401). The interim exception for the placeholder home page, which existed until the auth step, is gone: the home page needs a session like everything else.
