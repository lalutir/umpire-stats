# Deployment guide

The app runs on its own small DigitalOcean droplet, the same way as the Fiesta project: `docker-compose.yml`, `Caddyfile` and one `.env` in the repo root, `docker compose up -d --build`, a certificate that Caddy gets by itself, and snapshots that the app writes itself. Why: `decisions/0011-deployment-like-fiesta.md`.

> **Partly verified.** On every pull request CI checks the compose file and the Caddyfile and runs `npm run smoke` (section 14). Nobody has deployed this to a real server with a real domain and certificate. Treat the first deployment as a test and go through the checklist (section 12).

```
phone / laptop --HTTPS--> Caddy (certificate, ports 80/443)
                             |  internal network only
                             v
                    app (Node 22, port 3000, not published)
                             |
                     volume appdata:  /data/app.db (SQLite, WAL), /data/backups/, /data/attachments/
```

## 1. What you need

- A DigitalOcean account and an SSH key pair.
- The domain `lalutir.com`, DNS managed in Cloudflare. The app is served at **`knhb-statistieken.lalutir.com`**.
- This repository, reachable from the server.
- A password manager, for `APP_SECRET`, the account password and the recovery codes.

## 2. Create the droplet

Ubuntu LTS, Amsterdam (AMS3), Basic plan with 1 GB RAM, your SSH key. Tick **Backups** (weekly droplet backups) as a second safety net: the app's own snapshots live on the same disk as the database.

On a 1 GB droplet add swap before the first build, which needs more memory than running the app:

```bash
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 3. First login and hardening

```bash
ssh root@YOUR_SERVER_IP
adduser knhb
usermod -aG sudo knhb
rsync --archive --chown=knhb:knhb ~/.ssh /home/knhb
```

Check in a second terminal that `ssh knhb@YOUR_SERVER_IP` works. Then, as `knhb`:

```bash
sudo sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/; s/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sudo systemctl restart ssh
sudo sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication) '   # both must say "no"

sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
sudo apt-get update && sudo apt-get -y upgrade && sudo apt-get -y install unattended-upgrades
```

Docker **bypasses ufw for every port it publishes**. That is why `docker-compose.yml` publishes only Caddy's 80 and 443 and the app's port 3000 is only `expose`d. Never add a `ports:` entry to the `app` service. No DigitalOcean Cloud Firewall that limits 443 to Cloudflare: visitors connect to the droplet directly.

## 4. Install Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker knhb
exit                              # log in again so the group applies
ssh knhb@YOUR_SERVER_IP
docker compose version
```

Docker Engine 25 or newer is needed (`start_interval` of the healthcheck); this script installs a current one.

## 5. DNS: "DNS only"

In Cloudflare, `lalutir.com` > DNS > Records, add (or change) one record:

- **Type** `A`, **Name** `knhb-statistieken`, **IPv4** the droplet's address.
- **Proxy status: DNS only** (grey cloud).
- **No `AAAA` record.** Over IPv6, Docker's proxy would hide the visitor's address and the login limit would see every IPv6 visitor as one.

Why DNS only: Caddy gets its Let's Encrypt certificate over ports 80 and 443, so the name has to lead straight to the droplet, and the login limit uses the client address that Caddy sees, which behind Cloudflare's proxy would be a Cloudflare address. An old Cloudflare Origin certificate is no longer used and may be revoked. If `lalutir.com` has CAA records, one must allow `letsencrypt.org`.

Check before starting the stack that `nslookup knhb-statistieken.lalutir.com` prints the droplet's address.

## 6. Get the code

The repository is private, so give the server a read-only deploy key. On the server:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""
cat ~/.ssh/id_ed25519.pub
```

Add the printed line on GitHub under the repository's **Settings > Deploy keys** and leave **Allow write access** off. Then clone over SSH:

```bash
git clone git@github.com:lalutir/umpire-stats.git knhb-statistieken
cd knhb-statistieken
```

## 7. Configure

```bash
cp .env.example .env
chmod 600 .env
nano .env
```

Set these (add the line if it is not there):

| Variable | Value |
| --- | --- |
| `DOMAIN` | `knhb-statistieken.lalutir.com` |
| `APP_SECRET` | output of `openssl rand -base64 48` |
| `BACKUP_KEEP_DAYS` | optional, default `14` |

Docker Compose passes only these three to the containers; the other settings in the file are for development and are ignored in production. Compose stops with a message when `DOMAIN` or `APP_SECRET` is missing.

### `APP_SECRET`

The app refuses to start in production without an `APP_SECRET` of at least 32 characters (and not `change-me`). It encrypts the stored TOTP secrets and keys the recovery-code and IP hashes. **Back it up outside the server** (password manager). If it is lost or changed, every enrolled authenticator and recovery code stops working and the account has to be re-created (section 13). It is not part of the database snapshots.

## 8. Start it

```bash
docker compose up -d --build
docker compose ps                 # both "running", app "healthy"
docker compose logs -f            # Ctrl+C to leave; Caddy reports the certificate here
```

The first build takes several minutes. Caddy waits for a healthy app before it starts.

## 9. The owner account

There is no public sign-up:

```bash
docker compose exec app node build/scripts/create-user.js you@example.com
```

The command asks for the password twice with echo off and needs a terminal (do not add `-T`, never pass the password as an argument or variable). Then open `https://knhb-statistieken.lalutir.com` **right away**, log in, set up the authenticator and store the recovery codes in your password manager (they are shown once). Until that first login the account has a password but no TOTP (ADR 0003, first-use window). Without Docker, from a checkout: `npm run user:create -- you@example.com`.

## 10. Backups

The app does this by itself:

- once per day (Europe/Amsterdam), and at start-up when today's is missing, it writes `knhb-YYYY-MM-DD.db` into `/data/backups`, consistent even while it is in use;
- it keeps the newest 14 (`BACKUP_KEEP_DAYS`) of these snapshot files. Only old snapshot files are removed; the database keeps everything;
- before an update changes the database layout it writes `pre-migrate-v<n>-<date>.db`, and a restore keeps `pre-restore-<time>.db`. These are never removed.

Take one now (rewrites today's):

```bash
docker compose exec app node build/scripts/backup.js backup
```

**Off-site copy. Do this regularly and before every update:** everything above is on the droplet's own disk, so without a copy elsewhere a lost droplet loses the data. Copy both the snapshots and the imported originals (PDFs and `.xlsx` in `/data/attachments`, which the snapshots do not contain; the folder exists after the first import):

```bash
# on the server
rm -rf ~/offsite && mkdir ~/offsite
docker compose cp app:/data/backups ~/offsite/backups
docker compose cp app:/data/attachments ~/offsite/attachments

# on your own computer
scp -r knhb@YOUR_SERVER_IP:offsite ./knhb-copy-YYYY-MM-DD
```

The copies contain personal data, password hashes and encrypted TOTP secrets: keep them private.

The uploads themselves: an uploaded workbook is limited to 5 MB, and `BODY_SIZE_LIMIT=80M` (Dockerfile and compose file) lets a batch of PDFs through adapter-node; keep it above `MAX_TOTAL_BYTES` in `src/lib/server/import/limits.ts` (a test checks). Originals are stored in `pdf/` and `xlsx/` folders under their SHA-256.

## 11. Restore

The app must be stopped (the command refuses otherwise). It checks the backup first and keeps the current database as `pre-restore-<time>.db`; a damaged current database is moved aside under that name, not removed.

```bash
docker compose stop app
docker compose run --rm --no-deps app node build/scripts/backup.js restore /data/backups/knhb-2026-12-24.db
docker compose up -d
```

From a file of your own computer (copy it to `~/restore` on the server first, readable by everyone: `chmod 644`):

```bash
docker compose stop app
docker compose run --rm --no-deps -v ~/restore:/restore:ro app node build/scripts/backup.js restore /restore/knhb-2026-12-24.db
docker compose up -d
```

On a new droplet, also put the originals back (before or after the database):

```bash
docker compose run --rm --no-deps -v ~/restore/attachments:/restore:ro app sh -c 'mkdir -p /data/attachments && cp -r /restore/. /data/attachments/'
```

**Do this once before relying on it, then yearly**, and write the result in the restore drill log at the bottom of this file.

### Restore drill

1. Check the snapshot against the live database. Both files are only read, so the app keeps running:

   ```bash
   docker compose exec app node build/scripts/restore-verify.js /data/backups/knhb-2026-12-24.db
   ```

   It runs `PRAGMA integrity_check` on the backup and prints the row count of every table in the backup and live. `resultaat: ok` (exit 0; the commands print Dutch) means intact and no table with more rows than live; fewer rows is normal for an older snapshot. It fails (exit 1) on a damaged or unreadable file, a table missing on either side (also a snapshot from before an update that added a table) or more rows in the backup than live, which should not happen because data is never deleted. A file from your own computer can be checked the same way as it is restored above: `docker compose run --rm --no-deps -v ~/restore:/restore:ro app node build/scripts/restore-verify.js /restore/knhb-2026-12-24.db`. From a checkout without Docker: `npm run restore:verify -- <backup.db>` (live database: `DATABASE_PATH`).
2. Restore it somewhere that is not production, for example in a checkout on your own computer. Set `DATABASE_PATH` in the shell first (bash: `export DATABASE_PATH=./data/drill/app.db`; PowerShell: `$env:DATABASE_PATH = './data/drill/app.db'`), then run `npm run backup -- restore <backup.db>`. In the same shell, set `APP_SECRET` to the server's value (logging in needs it), start the app with `npm run dev`, log in and look at a few matches. Afterwards close that shell and remove the `data/drill` folder: it holds personal data.
3. Add one line to the log.

The data can also be taken out in an open format at any time: **Instellingen > Alle gegevens exporteren** (`decisions/0012-full-export.md`). That ZIP is not a backup to restore from.

## 12. Checklist after the first deployment

- `https://knhb-statistieken.lalutir.com` shows the login page with a valid certificate; `http://` redirects.
- Logging in with password and authenticator works on the phone; the app can be installed.
- `docker compose exec app ls /data/backups` shows today's snapshot.
- `docker compose ps` shows no published port for `app`.
- An off-site copy exists and one restore has been tried.
- `APP_SECRET` and the recovery codes are in the password manager.
- Optional: an uptime check on `/healthz` (public, returns only `ok`; `/robots.txt` disallows all crawlers) and a monthly look at `df -h`.

## Updating

```bash
cd ~/knhb-statistieken
docker compose exec app node build/scripts/backup.js backup     # always first, then copy it off-site
git pull
docker compose build --pull          # newest patch of the pinned Node image
docker compose pull caddy            # newest patch of the pinned Caddy minor
docker compose up -d
docker compose up -d --force-recreate caddy   # picks up a changed Caddyfile
docker compose logs --tail 50 app
docker image prune -f
```

Pending database migrations run when the new app starts, after it wrote the pre-migration copy. If that copy or a migration fails, or `APP_SECRET` is missing, short or still `change-me`, the app does not start (it keeps restarting) and Caddy answers 502. Read the logs and fix the cause.

Versions: Node is pinned by `ARG NODE_VERSION` in the `Dockerfile` and in `.nvmrc` (change both together), Caddy to a minor in `docker-compose.yml`. Dependabot proposes the other updates as pull requests. Logs are rotated at 3 x 10 MB per container; the app is limited to 512 MB of memory (raise `mem_limit` if a large import is killed). Caddy has a read-only root filesystem and only `NET_BIND_SERVICE`, so keep the `Caddyfile` world-readable (`chmod 644`); if Caddy does not start, check `docker compose logs caddy` first.

## Rollback

```bash
git log --oneline -5
git checkout PREVIOUS_COMMIT
docker compose up -d --build
# later, before the next git pull
git switch -
```

If the newer version had changed the database layout, **restore the copy made before the update with the current version first, then check out the old commit** (the old version has no newer migrations and would run on the changed database):

```bash
docker compose stop app
docker compose run --rm --no-deps app node build/scripts/backup.js restore /data/backups/pre-migrate-v7-2026-12-24.db
git checkout PREVIOUS_COMMIT
docker compose up -d --build
```

Matches entered after the update are not in that copy; they stay in the `pre-restore-<time>.db` the restore wrote.

## Never do this

- `docker compose down -v` or `docker volume rm`: that deletes the database, the snapshots and the certificates.
- Start a second app container on the same volume.
- Add a `ports:` entry to the `app` service.
- Turn Cloudflare's proxy on for this name (the login limit would see Cloudflare's addresses).
- Edit tracked files on the server (the next `git pull` fails).
- Commit `.env`.

## 13. Troubleshooting

- **No certificate:** check the DNS record (DNS only, no AAAA, right address), ports 80 and 443, and `docker compose logs caddy`. Let's Encrypt has rate limits, so fix the cause before restarting often; keep the `caddy_data` volume.
- **502:** the app is not healthy, see `docker compose logs app`.
- **Client address:** the app reads it from `X-Forwarded-For` (`ADDRESS_HEADER`, `XFF_DEPTH=1`), which Caddy sets to the address that connected.

### Locked out or lost the authenticator

- Too many failed attempts (your own typos): wait. One lock is at most 15 minutes and ends by itself.
- Locked again right after it ends, over and over: someone who knows your login email is guessing, and the first guess after every lock renews it (one wrong password per second from anywhere keeps you out for as long as they continue; it ends by itself 15 minutes after their last guess, and it is not a way into the account). Options, in order: block the source on the droplet (find the address with `sudo conntrack -L -p tcp --orig-port-dst 443` from the `conntrack` package, then `sudo iptables -I DOCKER-USER -s THAT_ADDRESS -j DROP`; ufw rules do not apply to Docker's ports, the rule is gone after a reboot, and it does not help against a source that rotates addresses), or log in under a different email: the attempt counter belongs to the email text and `audit_log` is append-only, so soft-deleting the user and running `create-user` again with the **same** email does not clear it. With a different email (it is only a login name, the app never sends mail) the counter starts at zero; this means re-enrolling the authenticator, as in the last bullet.
- Lost the authenticator: each recovery code logs you in once (type it in the code field). There is no way yet to enrol a new authenticator on an existing account, and regenerating recovery codes needs a current authenticator code, so use the recovery codes to get in and, before they run out, re-create the account as below.
- Lost the authenticator and the recovery codes, or lost `APP_SECRET`: nothing is deleted. On the server, soft-delete the user with the command below (the app image has no `sqlite3`, so a throwaway Alpine container opens the data volume), then run the create-user command again and enrol again (with a different email address if the account is locked out, see the second bullet). The match data is untouched.

  ```bash
  docker run --rm -it -v knhb-statistieken_appdata:/data alpine:3 sh -c \
    "apk add --no-cache sqlite >/dev/null && sqlite3 /data/app.db \"UPDATE user SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE email = 'you@example.com'\""
  ```

## 14. Local smoke test

```bash
npm run smoke
```

Builds the production image, starts `app` and `caddy` from `docker-compose.yml` (with `scripts/compose.smoke.yml` on top) for the domain `localhost`, where Caddy uses its own certificate authority, checks the running stack, tears it down and exits non-zero on any failure. It checks that:

- the app container becomes healthy, does not run as root, has a read-only root filesystem and keeps its database at `/data/app.db`;
- Caddy runs with a read-only root filesystem and all capabilities dropped (it gets `NET_BIND_SERVICE` back);
- `/inloggen` carries `X-Robots-Tag: noindex`, and a login post above 16 KiB gets 413;
- through Caddy, `/healthz` is `ok`, `http` redirects to `https`, `/inloggen` has HSTS and exactly one `Content-Security-Policy`, `/` without a session redirects to `/inloggen`, and the manifest, service worker and `robots.txt` are served;
- failed logins are logged with the real client address: made-up `X-Forwarded-For` and `CF-Connecting-IP` headers change nothing, another client gets another hash;
- a snapshot appears in `/data/backups`, and database and snapshot survive recreating the app container;
- a restore is refused while the app runs and works when it is stopped.

Needs Docker Engine 25 or newer, Docker Compose 2.24.4 or newer, network access and free ports 8443 and 8080. It needs no secrets, no `.env` and no `npm ci`. It uses its own compose project (`knhb-smoke`), so it leaves the real volumes alone. After a hard kill: `docker compose -p knhb-smoke down -v`.

Not covered: logging in with an account, the create-user command, and a real certificate.

The GitHub Actions workflow `.github/workflows/image.yml` runs it on every pull request and every push to `main`. It deploys and publishes nothing.

## Restore drill log

One line per drill, newest first, in this format:

```
date | snapshot | integrity | row counts backup/live | restored on | pass or fail | note
```

- `date`: day of the drill (YYYY-MM-DD); `snapshot`: file name that was checked.
- `integrity`: the `integriteitscontrole (integrity_check):` line of `restore:verify`.
- `row counts`: backup/live for at least `match`, `match_grade`, `match_revision` and `audit_log`, plus any table that did not say `ok`.
- `restored on`: where step 2 ran, or `not restored`.
- `pass or fail`: pass only when `restore:verify` said `resultaat: ok` and the restored app showed the data.

Example (fictional, not a real drill):

```
2027-01-10 | knhb-2027-01-10.db | ok | match 120/120, match_grade 310/310, match_revision 402/402, audit_log 95/96 | laptop | pass | audit_log one newer in live
```

Drills:

- (none yet)
