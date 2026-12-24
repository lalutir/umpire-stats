# 0013. A fully Dutch interface, including addresses and command output

Status: accepted

## Context

The pages were Dutch, but the address bar, the query string, the action names, the two refusals the framework wrote itself and the output of the owner's commands were English. The code, its route folders, the database values and the export are English and stay so.

## Decision

Translate at the edge.

- **One module**, `src/lib/urls.ts`, holds every Dutch name: page paths, query parameter names, the values that are English words, action names and fragment ids. It is plain data with no imports, so the service worker can bundle it.
- **Route folders stay English.** The universal `reroute` hook (`src/hooks.ts`) maps a Dutch path to the folder. Server code reads the query through `internalQuery()`; links, forms and redirects are written through `toPublic()`. Ids, dates, numbers and typed text pass through.
- **Old addresses keep working.** An English page address is answered with `308 Permanent Redirect` to the Dutch one (same method and body), on the same origin, before the session is looked at (ADR 0004). The redirects stay indefinitely: bookmarks, the installed app, stored offline pages and open tabs hold the old ones.
- **Not translated:** `/api`, `/healthz`, `/robots.txt`, the manifest, icons, `static/`, `/_app/` and the service worker; field names in POST bodies; database values; export table, column and JSON key names and the file names in the ZIP; command names, flags, exit codes and CSV headers; server log lines; build and development scripts.
- **Refusals in Dutch.** SvelteKit's own check on cross-origin form posts answers in English before any hook, so it is switched off (`csrf.trustedOrigins: ['*']`) and the same rule (form content types, `POST`, `PUT`, `PATCH`, `DELETE`, `Origin` equal to the app's) is the first thing the hook does, open paths included. As in SvelteKit it is off in `vite dev`. The hook also refuses a declared body above `BODY_SIZE_LIMIT`, and the endpoints answer other methods with a Dutch 405.
- **Commands** (`user:create`, `backup`, `restore`, `restore:verify`, `pdf:check`) print the strings of `nl.cli`. Messages from SQLite or the operating system follow a Dutch prefix as they are.

## Consequences

A new page needs a line in `PAGE_PATHS`, and a new query parameter or action a line in the same module; the end-to-end tests fail on any 308 during normal use, so a forgotten `toPublic` shows up there. The cross-origin protection now rests on the hook: `tests/unit/csp-static.test.ts` and `tests/integration/handle.test.ts` pin it. Ids of field errors (`#date`, `#homeTeam`) keep their English field names. A request with an unsupported method on a page or on `/healthz` gets SvelteKit's answer. Database module messages that only reach the server log are Dutch too, because the commands share them.

A renamed or translated address costs a second name to keep; route folders renamed to Dutch were rejected because they would put Dutch into the code and into `event.route.id`.
