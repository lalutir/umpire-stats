# Security

Single-user app holding personal data (match history, possibly fees and home-related travel data). The risk profile is "internet-facing, one trusted user", so the aim is a small attack surface done properly, not a complex system.

## Authentication

- No public registration. The owner account is created on the server with `npm run user:create -- <email>` (prompts for a password).
- Passwords: argon2id (`@node-rs/argon2`), minimum 12 characters, checked against a small common-password list.
- Second factor: TOTP (RFC 6238) required after setup, with one-time recovery codes (hashed). Passkeys (WebAuthn) are a planned upgrade.
- Sessions: random 256-bit token in an `HttpOnly; Secure; SameSite=Lax` cookie (`__Host-` prefix), only the SHA-256 hash stored server side, idle timeout 30 days, absolute 90 days (PWA on a phone should not log out weekly), rotated on login and on privilege change, revocable from settings.
- Login rate limiting: per IP and per account, exponential backoff, generic error messages, constant-time comparisons. Failed and successful logins go to `audit_log`.
- CSRF: SvelteKit origin check on form actions plus `SameSite`; state-changing JSON endpoints require the same origin and a custom header.

## Transport and edge

- Cloudflare SSL mode **Full (strict)** with a Cloudflare Origin CA certificate on Caddy; "Always use HTTPS", HSTS on.
- The origin accepts 443 only from Cloudflare IP ranges (DigitalOcean Cloud Firewall, not ufw: Docker bypasses ufw for published ports). SSH only from your own IP, key-only.
- Caddy trusts the client IP from `CF-Connecting-IP` only because the firewall guarantees traffic comes from Cloudflare. If the firewall rule is ever loosened, that header can be forged and IP rate limiting becomes unreliable.
- Optional extra gate: Cloudflare Access (free for up to 50 users) in front of the whole hostname. It adds a second login in front of the app. Test the PWA service worker and offline sync carefully if you enable it.

## Headers

Set in one place (Caddy): `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy` minimal, `Cross-Origin-Opener-Policy: same-origin`, and a strict CSP (`default-src 'self'`; SvelteKit nonces/hashes for inline scripts). `robots.txt` disallows everything, and pages send `X-Robots-Tag: noindex`.

## Data protection

- Database file only on the Docker volume; container runs as non-root, read-only root filesystem where possible.
- Backups: Spaces bucket private, versioning on, access key scoped to that bucket only. The bucket is encrypted at rest by DigitalOcean; consider Litestream client-side encryption if you want zero trust in the provider.
- Secrets only in `deploy/.env` on the server (mode 600) and in GitHub Actions secrets if CI deploys.
- Personal data (Excel, RefAssist exports) never enters git; `.gitignore` and `.claude/settings.json` enforce this.
- The app is private personal software, but it still processes personal data of others (names of fellow umpires, teams). Keep it to what is needed for the statistics, do not publish it, and delete nothing silently (see data policy).

## Dependency and supply chain

Lockfile committed, `npm ci` in CI and Docker, Dependabot weekly, `npm audit --omit=dev` in CI, minimal dependency list, pinned base images by digest or tag.

## Hardening checklist (tick off before first real data)

- [ ] Cloudflare Full (strict) + Origin cert installed
- [ ] DO Cloud Firewall: 443 from Cloudflare only, 22 from your IP only, 80 closed
- [ ] SSH password login disabled, root login disabled, unattended-upgrades on
- [ ] TOTP enabled on the owner account and recovery codes stored in a password manager
- [ ] Login rate limit verified by test
- [ ] Every route returns 302/401 without a session (automated test enumerates routes)
- [ ] CSP has no `unsafe-inline`/`unsafe-eval`
- [ ] Backup restored into a scratch droplet at least once
