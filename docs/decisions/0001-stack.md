# 0001. Application stack

Status: accepted (confirmed by the scaffold step)

## Context

Single-user PWA, mobile first, runs on one small droplet, must stay maintainable for years, built mostly by Claude Code.

## Decision

TypeScript end to end. SvelteKit 2 with `adapter-node` (UI and server in one deployable), `@vite-pwa/sveltekit` for the web app manifest, Drizzle ORM with committed SQL migrations on better-sqlite3, Vitest and Playwright for tests, ESLint and Prettier. Validation at every server boundary: zod, chosen and installed by the auth step (see "Dependencies added by the auth step").

### Pinned versions

| Package | Version | Why this version |
| --- | --- | --- |
| Node | 22 (`engines` `>=22.12.0`, `.nvmrc` 22, Docker `node:22-bookworm-slim`) | Vite 7 needs 22.12 or newer |
| `@sveltejs/kit` | `^2.70.4` | Latest 2.x, see "SvelteKit 2, not 3" below |
| `@sveltejs/adapter-node` | `^5.5.8` | adapter-node 6 requires Kit 3 |
| `svelte` | `^5.61.1` | Svelte 5 (runes) |
| `vite` | `^7.3.8` | Highest Vite that `@vite-pwa/sveltekit` 1.x and vite-plugin-svelte 6 allow |
| `@sveltejs/vite-plugin-svelte` | `^6.2.4` | Matches Vite 7 |
| `typescript` | `~5.9.3` | typescript-eslint 8.x supports TypeScript below 6.1 only; npm `latest` (7.x) is outside that |
| `vitest` | `^4.1.12` | First 4.x without the published vitest advisories |
| `eslint` + `typescript-eslint` + `eslint-plugin-svelte` | `^9.39.5`, `^8.76.0`, `^3.24.1` | Flat config |
| `prettier` + `prettier-plugin-svelte` | `^3.10.3`, `^4.2.0` | |
| `@vite-pwa/sveltekit` | `^1.1.0` | Manifest plugin, see "PWA" below |
| `@vite-pwa/assets-generator` | `^1.0.4` | PNG icons from one SVG |
| `drizzle-orm` / `drizzle-kit` | `^0.45.4` / `^0.31.11` | |
| `better-sqlite3` | `^13.2.0` | Ships prebuilt binaries, no compiler needed in the image |
| `@playwright/test` | `^1.66.1` | Chromium only, 390x844 |
| `@node-rs/argon2` | `^2.2.2` | Runtime. See "Dependencies added by the auth step" |
| `zod` | `^4.6.7` | Runtime. See below |
| `tsx` | `^4.23.16` | Dev. See below |
| `esbuild` | `^0.25.12` | Dev. See below |

Exact resolved versions are in `package-lock.json`.

### SvelteKit 2, not 3

npm `latest` tags do not match "SvelteKit 2": `@sveltejs/kit` `latest` is 3.x, `@sveltejs/adapter-node` 6.x needs Kit 3, and TypeScript `latest` is outside the ranges of Kit 2 and typescript-eslint. The versions above are one coherent, peer-checked set. Moving to Kit 3 is a separate, reviewed upgrade (adapter-node 6, newer vite-plugin-svelte, possibly `@vite-pwa/sveltekit` 2.x), not part of the scaffold.

Known consequence: `npm audit` (full, including devDependencies) reports one high finding in `@sveltejs/kit` below 3.2: a denial of service when parsing form data in experimental remote functions `form` (GHSA-3r8g-jcqq-3p5j), fixed only in Kit 3. The app does not enable `kit.experimental.remoteFunctions`, so the code path is not reachable. Revisit when upgrading to Kit 3.

The same `npm audit` entry also lists advisories that are fixed only in Kit 3 (or in `cookie` 0.7, which Kit 2 pins to 0.6). None is reachable in the scaffold, but two will matter in later steps:

- GHSA-pfhg-q3qv-9q6r (low): an enhanced form (`use:enhance`) on a route that accepts paths starting with `//`, such as a catch-all route, can navigate to another origin. The auth step adds the login form, so it must reject requests whose pathname starts with `//` in `handle` (the advisory's workaround) and must not add catch-all routes without that guard.
- GHSA-pxg6-pf52-xh8x (`cookie` below 0.7, low): cookie name, path and domain are not validated. Never pass request-derived values as the name, path or domain of `cookies.set`; use fixed names (the session cookie is `__Host-` prefixed).
- Not reachable at all: GHSA-27mw-82g8-phjj (prerendered pages with an untrusted `cache-control` from `setHeaders`; nothing is prerendered) and GHSA-6cf5-gc4q-fm3x (remote functions `query.batch`; remote functions are not enabled).

CI runs `npm audit --omit=dev --audit-level=high`, which covers only the runtime dependencies (`better-sqlite3`, `drizzle-orm`) and is clean; Kit and Svelte are bundled into `build/` from devDependencies, so run the full `npm audit` before releases.

### Dependencies added by the auth step

One line of reason each (CLAUDE.md: no new dependency without one):

- `@node-rs/argon2` (runtime): argon2id password hashing that runs on the thread pool, with prebuilt binaries for Windows, macOS and Linux (`@node-rs/argon2-linux-x64-gnu` is what the Docker image uses), so no compiler is needed. The lockfile records that optional binary and a test pins it.
- `zod` (runtime): schema validation on every server boundary (login forms, settings actions, the CLI argument). zod over valibot: server-only use where bundle size does not matter, more widely documented, and its inferred types are simple to read.
- `tsx` (dev): runs `npm run user:create` straight from TypeScript, with the same relative imports the bundle uses.
- `esbuild` (dev, `^0.25.12`): `scripts/build-cli.mjs` bundles the owner CLI into `build/scripts/create-user.js` for the image, where there is no tsx. It is pinned to the esbuild 0.25.x that `drizzle-kit` already hoists to the top of `node_modules`, so no extra copy and no churn in the lockfile (Vite 7 and `tsx` use their own nested 0.28.x, which is what builds the app; the CLI bundle uses the hoisted one). Fallback if that ever causes trouble: a Vite SSR build of the same entry.

### Dependency added by the PDF import step

- `pdfjs-dist` 6.5.438 (runtime, exact pin, installed with npm 11 so the lockfile diff only adds entries): reads the text layer of the RefAssist feedback PDFs with the position and font of every text item, which is how the selected (bold) option is found. Loaded lazily from `pdfjs-dist/legacy/build/pdf.mjs` in Node, so it costs nothing at start-up and needs no canvas. Alternatives not taken: `pdf-parse` and `pdf2json` expose no reliable font weight; shelling out to a Python tool would add a runtime to the image.

TOTP is implemented on `node:crypto` (about 30 lines, tested against the RFC 6238 vectors) instead of adding an OTP library, and there is no QR-code library: the setup page shows the secret as a grouped manual key and an `otpauth://` link, which is what a phone needs.

### Dependency added by the Excel import step

- `saxes` 6.0.0 (runtime, exact pin, installed with npm 11 so the lockfile diff only adds `saxes` and its one dependency `xmlchars`, neither has an install script): a small streaming XML parser (namespace aware, refuses a DOCTYPE through its options, no entity expansion) that reads the sheets inside an uploaded `.xlsx`. The ZIP container is read with `node:zlib` in `src/lib/server/import/xlsx/zip.ts`, so there is no ZIP library either. Alternatives not taken: `exceljs` 4.4.0 pulls `unzipper` (a high severity advisory that would fail the CI audit gate) and a large tree; SheetJS (`xlsx` on npm) is unmaintained there and carries open advisories; `fflate`, `jszip` and `adm-zip` would work but a bounded in-house reader (declared sizes checked before inflating, CRC check, no ZIP64, no encryption) is about 150 lines and does exactly what an upload limit needs. See ADR 0007.

### Dependency added by the RefAssist import step

- `htmlparser2` 12.0.0 (runtime, exact pin, installed with npm 11 so the lockfile diff only adds it and the `dom*` and `entities` packages it uses, none with an install script): a forgiving HTML parser for the saved RefAssist appointments page. `saxes` reads XML only and would refuse ordinary HTML. It runs no scripts and loads nothing. Alternatives not taken: `jsdom` and `cheerio` are much larger for reading a few fields. See ADR 0009.

### Dependencies added by the offline step

- `@axe-core/playwright` (dev): automated WCAG checks of the logged-in pages in the e2e tests, which Lighthouse cannot reach without a session.
- `lighthouse` 13.9.1 is **not** in the lockfile: CI runs it with `npx` at that exact version for the login page only, to keep its large tree out of installs. The offline support itself (worker, IndexedDB outbox) adds no dependency.

### PWA

`@vite-pwa/sveltekit` 1.x with `strategies: 'injectManifest'` supplies the manifest (`/manifest.webmanifest`, generated from `src/lib/pwa/manifest.ts`). SvelteKit itself builds `src/service-worker.ts` to `/service-worker.js`; the plugin runs `injectManifest` over that output with `injectionPoint: undefined`, so it injects **no precache manifest and no workbox**: the worker is hand-written and takes the file list from SvelteKit's `$service-worker` (ADR 0010). Registration is manual (`src/lib/pwa/register.ts`), production only.

The first build of this configuration passed in the scaffold step (one `<link rel="manifest">`, the worker at `/service-worker.js`). Do not use `strategies: 'generateSW'` on 1.x: even with `globPatterns: []` it precaches the client assets.

Fallbacks if a future Kit release breaks this combination, in order: (A) adjust the options on 1.x; (B) `@vite-pwa/sveltekit` 2.x with `withPwa` (the plugin's recommended path for Kit 2.63+; it ignores `svelte.config.js`, so the adapter must be passed inline, the option key is `strategies`, building a worker with `buildSW` needs rolldown and a `swDest` ending in `.js`, and it needs Node 22.14 or newer); (C) drop the plugin and serve the manifest from a `src/routes/manifest.webmanifest/+server.ts` route built from `manifest.ts`. The 1.x line is labelled legacy for Kit 2.63 and newer by the plugin's own README, which is why B and C are written down.

### Tooling notes

- `vitest` 4.1.x cannot be resolved from scratch by npm 10.9.x (arborist fails with `Cannot read properties of null (reading 'edgesOut')`). `package-lock.json` was therefore generated with npm 11 (`npx npm@11 install`). `npm ci` works with npm 10.9 (checked). An incremental `npm install <pkg>` with npm 10.9 rewrites existing lockfile entries (it drops their `libc` fields, which changes which optional Linux binary npm picks), so add dependencies with `npx npm@11 install <pkg>` and check that `git diff package-lock.json` only adds entries. The auth step did exactly that.
- Vitest uses its own `vitest.config.ts` (SvelteKit plugin only) so the PWA plugin stays out of unit test runs. Unit and integration tests live in `tests/`, end-to-end tests in `tests/e2e` (Playwright, against the production build).
- `.npmrc` sets `ignore-scripts=true`. better-sqlite3 13 ships prebuilt binaries but also a `binding.gyp`; with a lockfile, npm 10 does not see the package's `gypfile: false` and runs `node-gyp rebuild`, which fails without Python and a C++ toolchain (Windows without Visual Studio, the Docker slim image). Skipping install scripts avoids that, and also keeps third-party code from running on install. Consequence: the `prepare` script (`svelte-kit sync`) does not run on install; `dev`, `build`, `check` and `test` sync on their own. A future dependency that truly needs an install script must be handled explicitly (for example `npm rebuild <pkg>`), not by lifting this setting.
- Line endings are LF everywhere (`.gitattributes` `eol=lf`, Prettier `endOfLine: lf`), also on Windows checkouts.

## Alternatives considered

- Next.js: heavier, more moving parts for a single-user app, PWA support less direct.
- Separate SPA plus API: two deployables and an extra auth surface for no benefit here.
- Python (FastAPI) plus a JS front end: two languages to maintain.
- SvelteKit 3 straight away: see above; deferred to its own upgrade.

## Consequences

One container, one language, small bundles. The team of one needs to know SvelteKit conventions; Claude Code handles that well. If SvelteKit is swapped, only `docs/ARCHITECTURE.md` and the commands in `CLAUDE.md` change, the data model and deployment stay the same. The pins above must be moved together (Kit, adapter, Vite, plugin-svelte, TypeScript, typescript-eslint).
