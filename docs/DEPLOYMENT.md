# Deployment: DigitalOcean + Caddy + Cloudflare

Target: `https://knhb-statistieken.lalutir.com`. One small droplet (1 vCPU / 1-2 GB RAM is plenty), Ubuntu LTS, Docker Compose.

## 1. Cloudflare (lalutir.com)

1. DNS: add an `A` record `knhb-statistieken` pointing to the droplet's IPv4 (and `AAAA` if you use IPv6), **Proxied** (orange cloud).
2. SSL/TLS: set mode **Full (strict)**. Enable "Always Use HTTPS" and HSTS (Edge Certificates).
3. SSL/TLS > Origin Server > **Create Certificate** (RSA or ECC, hostname `knhb-statistieken.lalutir.com`, 15 years). Save the certificate as `deploy/certs/origin.pem` and the private key as `deploy/certs/origin.key` on the droplet only. Never commit them. (They are only trusted by Cloudflare, which is fine because only Cloudflare connects to the origin.)
4. Optional: WAF custom rule that blocks requests to the hostname from countries you never log in from; Bot Fight Mode on.
5. Optional: Cloudflare Access in front of the hostname as a second gate (see `SECURITY.md` for the PWA caveat).

Alternative to the Origin certificate: build Caddy with the `caddy-dns/cloudflare` module and let it obtain a Let's Encrypt certificate via DNS-01 with a scoped API token. It works while proxied but needs a custom Caddy image, so the Origin certificate is the default here.

## 2. Droplet

1. Create the droplet in Amsterdam (AMS3) with your SSH key, **enable droplet backups** (weekly) as the third backup layer.
2. Harden: non-root sudo user, `PermitRootLogin no`, `PasswordAuthentication no`, `unattended-upgrades`, `fail2ban` optional.
3. Install Docker Engine and the Compose plugin from Docker's official apt repository.
4. **DigitalOcean Cloud Firewall** (Networking > Firewalls) attached to the droplet:
   - Inbound TCP 443 from Cloudflare's IP ranges only (https://www.cloudflare.com/ips-v4 and `ips-v6`; refresh occasionally).
   - Inbound TCP 22 from your own IP (or a VPN) only.
   - No inbound 80. Outbound: allow all.
   Do this at the cloud firewall, not with ufw: published Docker ports bypass ufw rules.
5. Clone the repo to `/opt/knhb-statistieken` (deploy key or HTTPS token, read-only).

## 3. Backups (data is kept forever)

Three independent layers:

1. **Litestream** (container in the compose file) streams the SQLite WAL to a DigitalOcean Space. Create a Space `knhb-statistieken-backup` in AMS3, enable **versioning**, create a Spaces access key limited to that bucket, put the values in `deploy/.env`. Do not configure lifecycle rules that expire objects.
2. **`deploy/backup.sh`**: dated, consistent local snapshots in `/var/backups/knhb-statistieken`, never pruned (a few MB per year). It also copies the original import PDFs (`/data/attachments`, see below) next to them, without overwriting or pruning. Add a cron entry: `15 3 * * * /opt/knhb-statistieken/deploy/backup.sh`. `deploy.sh` also runs it before every update.
3. **Droplet backups** from DigitalOcean (whole-machine safety net).

**Imported originals.** The PDFs and the `.xlsx` of imports are stored on the data volume in `/data/attachments` (`ATTACHMENTS_DIR`, folders `pdf/` and `xlsx/`), named after their SHA-256. `backup.sh` copies the whole folder, so both kinds are included. Litestream replicates only the database, so these files are covered by `backup.sh` and the droplet backups, not by the Space. Everything read from a PDF or a workbook is also in the database (`import_row.raw_json`), so a lost original loses the file, not the data. An uploaded workbook is limited to 5 MB, far below `BODY_SIZE_LIMIT`. `BODY_SIZE_LIMIT=80M` (Dockerfile and compose file) lets an upload of many PDFs through adapter-node, which refuses more than 512 kB by default; keep it above `MAX_TOTAL_BYTES` in `src/lib/server/import/limits.ts` (a test checks).

Plus the in-app full export (CSV/JSON including deleted rows and revisions), which you should download occasionally and keep in your own storage.

### Restore drill (do this once before relying on it, then yearly)

```bash
# Restore latest replica into a scratch directory on any machine with litestream installed
litestream restore -config deploy/litestream.yml -o /tmp/restored.db /data/app.db
sqlite3 /tmp/restored.db "PRAGMA integrity_check; SELECT count(*) FROM match;"
```
Write the date of the last successful drill at the bottom of this file.

## 4. First deploy

```bash
cd /opt/knhb-statistieken
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env   # fill in the values; APP_SECRET: openssl rand -base64 48
# place deploy/certs/origin.pem and origin.key
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml exec app node build/scripts/create-user.js you@example.com
```
Try the stack on your own machine first with `npm run smoke` (section 7). The droplet needs Docker Engine 25 or newer (`start_interval` of the healthcheck), which the official apt repository provides. `deploy.sh` and `backup.sh` are executable in git.

`exec` allocates a terminal by default, which the command needs: it asks for the password twice with echo off and refuses to run without a TTY (do not add `-T`, and never pass the password as an argument or variable). It applies pending migrations first, so it also works before the app has ever started. Without Docker, from a checkout: `npm run user:create -- you@example.com`.

Then open the site **right away**, log in, set up the authenticator on the page that follows and store the recovery codes in a password manager (they are shown once). Until the first login finishes, the account has a password but no TOTP; see ADR 0003 (first-use window).

### `APP_SECRET`

The app refuses to start in production without an `APP_SECRET` of at least 32 characters (and not `change-me`). It encrypts the stored TOTP secrets and keys the recovery-code and IP hashes. **Back it up outside the server** (password manager). If it is lost or changed, every enrolled authenticator and recovery code stops working and the account has to be re-created (below).

### Client address behind Caddy

`deploy/docker-compose.yml` sets `ADDRESS_HEADER=X-Forwarded-For` and `XFF_DEPTH=1` for the app so that login rate limiting sees the real client address (Caddy sends `CF-Connecting-IP` as `X-Forwarded-For`). Check `docker compose logs app` after the first login attempt from outside. If the header is missing, the app treats all requests as one address; the per-account limit still works.

### Locked out or lost the authenticator

- Too many failed attempts (your own typos): wait. One lock is at most 15 minutes and ends by itself.
- Locked again right after it ends, over and over: someone who knows your login email is guessing, and the first guess after every lock renews it (one wrong password per second from anywhere keeps you out for as long as they continue; it ends by itself 15 minutes after their last guess, and it is not a way into the account). Options, in order: block or challenge the source in Cloudflare (a WAF custom rule or a rate limiting rule on the path `/login`; see step 1.4, it does not help against a source that rotates addresses), or log in under a different email: the attempt counter belongs to the email text and `audit_log` is append-only, so soft-deleting the user and running `user:create` again with the **same** email does not clear it. With a different email (it is only a login name, the app never sends mail) the counter starts at zero; this means re-enrolling the authenticator, as in the last bullet.
- Lost the authenticator: each recovery code logs you in once (type it in the code field). There is no way yet to enrol a new authenticator on an existing account, and regenerating recovery codes needs a current authenticator code, so use the recovery codes to get in and, before they run out, re-create the account as below.
- Lost the authenticator and the recovery codes, or lost `APP_SECRET`: nothing is deleted. On the server, soft-delete the user with the command below (the app image has no `sqlite3`, so a throwaway Alpine container opens the data volume), then run the create-user command again and enrol again (with a different email address if the account is locked out, see the second bullet). The match data is untouched.

  ```bash
  docker run --rm -it -v knhb-statistieken_appdata:/data alpine:3 sh -c \
    "apk add --no-cache sqlite >/dev/null && sqlite3 /data/app.db \"UPDATE user SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE email = 'you@example.com'\""
  ```

## 5. Updating

`./deploy/deploy.sh` (fast-forward to `origin/main`, snapshot, rebuild, restart). Automating this from GitHub Actions over SSH is a later prompt; keep deploys manual until the app is stable.

The new container applies pending database migrations when it starts, after the snapshot that `deploy.sh` just took. If one fails, or `APP_SECRET` is missing, short or still `change-me`, the app does not start (it keeps restarting). Caddy waits for a healthy app before it starts, so on a first deploy, or whenever Compose recreates Caddy, nothing listens on 443 (Cloudflare shows a 52x error); a Caddy that is already running answers 502. Read `docker compose -f deploy/docker-compose.yml logs app` and fix the cause. To go back to the previous version, check it out and run `docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build` yourself (`deploy.sh` would fast-forward to `origin/main` again). The pending migrations run in one transaction, so one that fails in SQL leaves the data as it was; restore the snapshot only if the data looks wrong (see the restore drill above).

## 6. Monitoring (light)

`/healthz` endpoint (no auth, returns only `ok`; `/robots.txt` is also public and disallows all crawlers), UptimeRobot or Cloudflare health check on it, and a monthly look at disk usage. Litestream logs show replication lag: `docker compose logs litestream`.

## 7. Local smoke test

```bash
npm run smoke
```

Builds the production image, starts `app` and `caddy` from `deploy/docker-compose.yml` (with `deploy/docker-compose.smoke.yml` on top) behind a throwaway self-signed certificate on `https://127.0.0.1:8443`, checks the running stack, tears it down and exits non-zero on any failure. It checks that:

- the app container becomes healthy, does not run as root, has a read-only root filesystem and keeps its database at `/data/app.db`;
- through Caddy, `/healthz` is `ok`, `/login` has HSTS and exactly one `Content-Security-Policy`, `/` without a session redirects to `/login`, and the manifest, service worker and `robots.txt` are served;
- two failed logins (made-up address) are refused and logged in `audit_log` with two different client address hashes, so the origin check and the header chain behind Caddy work;
- the database survives recreating the app container;
- `deploy/backup.sh` writes a snapshot (skipped on Windows).

Needs Docker Engine 25 or newer, Docker Compose 2.24.4 or newer, network access (base images, Alpine packages) and a free port 8443. It needs no secrets and no `npm ci`. It uses its own compose project (`knhb-smoke`) and temporary certificate folder, so it leaves the real volumes and `deploy/certs/` alone. After a hard kill: `docker compose -p knhb-smoke down -v`.

Not covered: logging in (no browser and no account), the create-user command, Litestream replication to Spaces, the Cloudflare origin certificate and real Cloudflare traffic.

The GitHub Actions workflow `.github/workflows/image.yml` runs it on every pull request and every push to `main`. It deploys and publishes nothing.

## Restore drill log

- (none yet)
