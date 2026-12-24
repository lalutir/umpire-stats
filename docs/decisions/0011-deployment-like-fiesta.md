# 0011. Deploy like the Fiesta project: one root `.env`, automatic HTTPS, app-written backups

Status: accepted. Supersedes the backup part of ADR 0002.

## Context

The first deployment design needed a compose file and an env file under `deploy/` (passed with flags on every command), a hand-placed Cloudflare Origin certificate, a cloud firewall limited to Cloudflare's address ranges, Litestream with Spaces keys, a cron entry and two shell scripts. Every one of these is a manual step that can be wrong without anyone noticing. The owner asked for the same setup as the Fiesta project.

## Decision

- `docker-compose.yml`, `Caddyfile` and `.env` in the repo root; `docker compose up -d --build` is the deploy. Compose passes named variables only (`DOMAIN` and `APP_SECRET` required, `BACKUP_KEEP_DAYS` optional), so a development `.env` cannot change container paths.
- Caddy gets a Let's Encrypt certificate itself on ports 80 and 443. Cloudflare is DNS only.
- The app writes `/data/backups/knhb-YYYY-MM-DD.db` once per Amsterdam day (`VACUUM INTO`, temporary file, rename) and keeps the newest 14. Before pending migrations change an existing database it writes `pre-migrate-v<n>-<date>.db`, and it does not migrate when that fails.
- `backup.js backup|restore <file>` in the image. Restore validates the file, refuses while the database is in use and keeps the current database as `pre-restore-<time>.db`.
- The copy off the server is made by hand.

Kept different from Fiesta: the image is Debian bookworm-slim, not alpine (native `better-sqlite3` and argon2 binaries), the owner account is made with a prompted password (no password in `.env`), and there is no purge of user data.

## Data kept forever

Rotation removes only files named `knhb-YYYY-MM-DD.db` (and leftovers of an interrupted write) in the backups folder. It removes copies, never data: the database keeps every row and revision. `pre-migrate`, `pre-restore` and other files are never removed.

## Alternatives considered

- Keep Litestream: continuous off-site replication, but another service, bucket and keys to set up and check, and silent when broken.
- Cloudflare proxy with a DNS-01 certificate: keeps the WAF but needs a custom Caddy image, an API token on the server and a header chain that only a firewall makes safe.
- Automatic off-site copy: needs credentials on the server; can be added later.

## Consequences

- **Continuous off-site replication is gone.** Losing the droplet loses everything since the last manual copy (or droplet backup). Copy before every update and regularly, including `/data/attachments`.
- No Cloudflare WAF or DDoS protection; a source is blocked on the droplet. The app's own login limits are unchanged.
- The snapshots share a disk with the database.
- The pre-migration copy and the daily snapshot need free disk space of a few times the database size.
