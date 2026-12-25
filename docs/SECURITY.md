# Security

Single-user app holding personal data (match history, possibly fees and home-related travel data). The risk profile is "internet-facing, one trusted user", so the aim is a small attack surface done properly, not a complex system.

## Authentication

- No public registration. The owner account is created on the server with `npm run user:create -- <email>` (prompts for a password with echo off; in the container see `DEPLOYMENT.md`). No route or form action creates a user; a test enforces that.
- Passwords: argon2id (`@node-rs/argon2`, m = 19 MiB, t = 2, p = 1), 12 to 256 characters, checked against a small common-password list. An unknown email still costs one hash (dummy hash), so timing does not reveal accounts.
- Second factor: TOTP (RFC 6238) is mandatory. A password step alone only gives a 15-minute `pending` session; a user without TOTP can reach only `/instellen/totp` and `/uitloggen` until the authenticator is confirmed. A code works once (replay is rejected and audited). The TOTP secret is stored AES-256-GCM encrypted under a key derived from `APP_SECRET`. Ten one-time recovery codes are stored as keyed hashes and shown once. Passkeys (WebAuthn) are a planned upgrade.
- Sessions: random 256-bit token in an `HttpOnly; Secure; SameSite=Lax` cookie named `__Host-session` (`Secure` is set explicitly, so it also works on `http://localhost`), only the SHA-256 hash stored server side, idle timeout 30 days, absolute 90 days (PWA on a phone should not log out weekly), rotated at every step (password, second factor, TOTP enrolment), revocable from settings. Revoked and expired sessions stay in the table (`deleted_at`, timestamps); nothing is purged.
- Login rate limiting: generic error messages and constant-time comparisons, one argon2 verify per attempt (real or dummy), all checks inside a serial in-process gate. After 5 failures for one account (any address) or from one address (any account), further attempts are refused for `min(15 min, 30 s * 2^(n-5))` from the last failure, also when the password is right. The counters are derived from the append-only `audit_log` (failure rows are never merged; the refusal rows are written at most once per address per minute). The address is stored only as a keyed hash. Known limit: the first attempt after a lock ends is a real guess, and a failing one starts the next lock, so someone who knows the owner's email and keeps sending wrong passwords (one per second is enough, from any address) keeps the account locked for as long as they keep at it; it ends by itself 15 minutes after their last guess. That is a denial of service, not a way in (strong password plus mandatory TOTP). Likewise more than 9 simultaneous login requests make the serial gate refuse the owner until the flood stops. Ways out and the reasoning: `decisions/0003-auth.md` and `DEPLOYMENT.md` (blocking the source on the droplet, or logging in under a different email, because the counter belongs to the email text).
- Audit: every login success, password failure, second-factor failure, rate-limited attempt, recovery-code use, logout, session revoke, TOTP enrolment and recovery-code regeneration writes one `audit_log` row, never with a password, code or token. So does every full export (`data.export`). Tournament changes made by hand and confirmed backfill links write `tournament.*` rows, without note texts.
- Full export (`POST /exporteren/downloaden`, `decisions/0012-full-export.md`): behind the session check, `Content-Disposition: attachment` and `Cache-Control: no-store`, without password hashes, TOTP secrets, session token hashes and recovery-code hashes. The ZIP holds personal data and is not encrypted. The temporary database copy it is built from is removed afterwards and swept at app start.
- CSRF: a form post whose `Origin` is missing or foreign is refused by the hook (SvelteKit's own rule, moved there so the refusal is Dutch, ADR 0013; `csrf.trustedOrigins` switches the built-in one off), plus the hook rejects any non-GET request whose `Origin` is not the app's own origin; state-changing JSON requests under `/api` also need `X-Requested-With: fetch`. Logout and session revoke are POST only.
- Request guard: `hooks.server.ts` is default-deny. Only the paths in `decisions/0004-public-routes.md` are reachable without a session, matched exactly; everything else gets a redirect to `/inloggen` (HTML navigations) or 401. Paths starting with `//` are refused (SvelteKit advisory GHSA-pfhg-q3qv-9q6r).
- Anonymous bodies: a `POST` to `/inloggen` or `/uitloggen` with more than 16 KiB, or with a chunked body, gets 413 before anything is read (`BODY_SIZE_LIMIT` is 80M for the imports and the app has 512 MB of memory). Every other route refuses a request without a session before reading its body.
- Errors: refusals are short Dutch plain text. Unexpected errors show the Dutch error page (`+error.svelte`, or `src/error.html` when that cannot render), never a message or stack. The server log gets the status, the route, the error class, a driver code and stack frames (`src/lib/server/errors.ts`): never a message, a cause, the URL or bound query values. A test refuses a raw error object in `console` calls.

## Transport and edge

- Caddy terminates TLS with its own Let's Encrypt certificate and redirects HTTP to HTTPS; HSTS on. Cloudflare only serves DNS ("DNS only"): there is no WAF or DDoS protection in front of the droplet.
- Only Caddy publishes ports (80, 443 and 443/udp); the app's port is internal. ufw allows SSH and those ports; it cannot filter ports that Docker publishes (block a source in the `DOCKER-USER` chain). SSH key-only, no root login.
- The app reads the client address from `X-Forwarded-For` through adapter-node (`ADDRESS_HEADER=X-Forwarded-For`, `XFF_DEPTH=1` in `docker-compose.yml`), so it takes the last address Caddy added. Caddy replaces whatever a client sends with the address that connected, so a made-up header has no effect (the smoke test checks). This only holds without a proxy in front of Caddy. No `AAAA` record: Docker's IPv6 proxying would give all IPv6 visitors one address.
- The app container runs as non-root with a read-only root filesystem, no Linux capabilities, no new privileges and a memory limit.
- The Caddy container has a read-only root filesystem, no new privileges and one capability (`NET_BIND_SERVICE`). It runs as root inside the container and writes only to its two volumes and `/tmp`. Without `DAC_OVERRIDE`, the `Caddyfile` must stay world-readable (a git checkout is, unless the umask is stricter than 022).

## Headers

Caddy sets `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy` minimal and `Cross-Origin-Opener-Policy: same-origin`. The **app, not Caddy, sets the Content-Security-Policy**, in one place (`kit.csp` in `svelte.config.js`, nonce mode), so the nonce and the policy cannot drift apart; Caddy must not add a second CSP header (a test checks the Caddyfile). The policy has `default-src 'self'`, nonce-based `script-src`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and `frame-ancestors 'none'`, with no `unsafe-inline` and no `unsafe-eval` in any directive. One exception is a hash: SvelteKit's route announcer element carries an inline `style` attribute that the framework generates, which is allowed through `style-src-attr` with `unsafe-hashes` and the SHA-256 of exactly that value (a test recomputes it from SvelteKit's source, so an upgrade that changes it fails loudly). Login and authenticated responses also send `Cache-Control: no-store`. `robots.txt` disallows everything. `X-Robots-Tag: noindex, nofollow` is set by Caddy on everything and by the app on every response that passes its hook, and the pages carry the matching `robots` meta tag (also the fallback error page and the offline page).

Known limits: files from `static/` and `/_app/` do not pass the hook, so they get `noindex` from Caddy only; a body that only turns out to exceed `BODY_SIZE_LIMIT` while it is read is refused by adapter-node, and an unsupported method on a page or `/healthz` by SvelteKit, both in English. A form post with an expired session gets a plain-text "not logged in" page, not a redirect.

## Data on the device

Offline support (ADR 0010) keeps two things on the phone, unencrypted: HTML of a few recently viewed pages (Cache Storage, at most 50) and the outbox of matches not yet synced (IndexedDB). The pages are deleted by the logout button and whenever the server answers for `/inloggen`, so also after an expired or revoked session once the app reaches the server. The outbox is kept, tied to the account, and only that account's session sends it; logout warns when something is waiting. Logging out without a connection deletes the pages but cannot revoke the server session. A refused sync (401) or a background page fetch does not delete them by itself; opening a page while the server is reachable does, through the redirect to `/inloggen`. A lost phone: revoke the session in Settings on another device (the data already on the phone stays there until the app next reaches the server).

## Data protection

- Database file only on the Docker volume; container runs as non-root, read-only root filesystem where possible.
- Backups: snapshots sit on the data volume (ADR 0011). Copies taken off the server hold personal data, password hashes and encrypted TOTP secrets: keep them private.
- Secrets only in `.env` on the server (mode 600). CI needs no secrets.
- Personal data (Excel, RefAssist exports) never enters git; `.gitignore` and `.claude/settings.json` enforce this.
- The app is private personal software, but it still processes personal data of others (names of fellow umpires, teams). Keep it to what is needed for the statistics, do not publish it, and delete nothing silently (see data policy).

## Uploaded files

The uploads are the feedback PDF import (`/importeren`), the Excel import (`/importeren/excel`) and the RefAssist page import (`/importeren/refassist`), all behind the login like every route.

- Limits are enforced before anything is parsed: 300 files, 2 MB each, 64 MB in total, `%PDF` header and at most 6 pages; the server refuses larger bodies (`BODY_SIZE_LIMIT`).
- A file is only read for text and font information with `pdfjs-dist` (no rendering, no scripts run). A file that cannot be read is recorded as failed and nothing of it is imported.
- Originals are stored on the data volume under their SHA-256 (`pdf/ab/cd/<sha256>.pdf`). The uploader's file name never becomes part of a path; it is kept only as text (control characters removed, at most 200 characters) and escaped when shown.
- The attachments folder is outside `static/` and no route serves a single file from it; only the full export reads it (behind the session check, `Content-Disposition: attachment`, and only paths the app itself would have written). Any other download route must do the same.
- An uploaded `.xlsx` (ADR 0007) is checked before anything is parsed: the name must end in `.xlsx`, the bytes must start with the ZIP signature, at most 5 MB (the route refuses a larger body before reading it), at most 200 ZIP entries, no ZIP64, no encryption, no duplicate or unsafe entry names, and a declared uncompressed size of at most 50 MB read from the central directory before anything is inflated. Each part is inflated with a hard output cap equal to its declared size and its length and CRC are verified, so a lying header cannot inflate past the limit; nothing is extracted to disk. Macro workbooks (`vbaProject.bin`, macro content types) are refused. The XML is read by `saxes` with a DOCTYPE refused and no entity expansion. External links are never followed: the reader looks only at the workbook, sheet and shared-string parts. At most 5,000 rows a sheet and 60 columns. A refused file gives a Dutch message and nothing is stored. The original is kept under its hash (`xlsx/ab/cd/<sha256>.xlsx`), never under the uploader's name.
- A saved RefAssist page (ADR 0009) holds a request-verification token and account ids. It is at most 2 MB, must be an `.htm` or `.html` file, is read in memory and never stored. Only the fields of the appointment cards are kept; nothing else reaches the database or a log.
- Moving older cup matches to one competition writes `match.competition_split`.
- Import runs, confirmations and undos are written to the audit log (`import.applied`, `import.discarded`, `import.undone`), and a bulk edit of matches writes `match.bulk_edit`.

## Dependency and supply chain

Lockfile committed, `npm ci` in CI and Docker, Dependabot weekly, `npm audit --omit=dev` in CI, minimal dependency list, pinned base images by digest or tag.

The CI gate sees runtime dependencies only. SvelteKit and Svelte are devDependencies that are bundled into `build/`, so run the full `npm audit` before a release. State on 2026-12-24: production audit clean; full audit 12 findings (2 low, 9 moderate, 1 high), all with a breaking upgrade as the only fix:

| Package | Why it is accepted |
| --- | --- |
| `@sveltejs/kit` (high; with `adapter-node` and `@vite-pwa/sveltekit` through it) | Needs remote functions, prerendering or `use:enhance`; none is used (a test pins this) and `//` paths are refused. Details in `decisions/0001-stack.md`. |
| `cookie` (low, bundled) | Needs request-derived cookie names, paths or domains; the one cookie has fixed ones. |
| `esbuild` under `drizzle-kit` | A development server flaw; `drizzle-kit` only generates migrations and is not in the image. |
| `glob`, `minimatch`, `workbox-build`, `vite-plugin-pwa` | Build-time only, on this repository's own file names; not in the image. |

## Hardening checklist (tick off before first real data)

- [ ] Cloudflare record is "DNS only", no AAAA record, certificate issued
- [ ] ufw: SSH, 80 and 443 only; the app service publishes no port
- [ ] SSH password login disabled, root login disabled, unattended-upgrades on
- [ ] TOTP enabled on the owner account and recovery codes stored in a password manager
- [ ] `APP_SECRET` (at least 32 characters) set in `.env` and backed up outside the server; losing it voids the stored TOTP secrets and recovery codes
- [x] Login rate limit verified by test
- [x] Every route returns 303/401 without a session (automated test enumerates routes)
- [x] CSP has no `unsafe-inline`/`unsafe-eval`
- [ ] Off-site copy made (snapshots and attachments) and one restore tried

## Only verifiable on the real server

Nothing here has been checked by the tests; verify it on the droplet or in CI before relying on it.

- `npm run smoke` and the Image workflow: the image build, Caddy starting with a read-only root and one capability, the client address behind a real Caddy.
- The real certificate, TLS, HSTS and the HTTP to HTTPS redirect.
- The Cloudflare record ("DNS only", no AAAA record) and that no proxy sits in front of Caddy.
- ufw, the published ports, SSH settings and unattended-upgrades.
- TOTP on the owner account, stored recovery codes, `APP_SECRET` backed up, `.env` mode 600.
- An off-site copy and one restore.
- The login, TOTP and match flows on a real phone and with a screen reader (the tests run axe in Chromium only).
