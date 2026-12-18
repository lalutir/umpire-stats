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
2. **`deploy/backup.sh`**: dated, consistent local snapshots in `/var/backups/knhb-statistieken`, never pruned (a few MB per year). Add a cron entry: `15 3 * * * /opt/knhb-statistieken/deploy/backup.sh`. `deploy.sh` also runs it before every update.
3. **Droplet backups** from DigitalOcean (whole-machine safety net).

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
docker compose -f deploy/docker-compose.yml exec app node build/scripts/create-user.js you@example.com   # exact command is set by the auth prompt
```
Then open the site, log in, enable TOTP, store the recovery codes.

## 5. Updating

`./deploy/deploy.sh` (fast-forward to `origin/main`, snapshot, rebuild, restart). Automating this from GitHub Actions over SSH is a later prompt; keep deploys manual until the app is stable.

## 6. Monitoring (light)

`/healthz` endpoint (no auth, returns only `ok`), UptimeRobot or Cloudflare health check on it, and a monthly look at disk usage. Litestream logs show replication lag: `docker compose logs litestream`.

## Restore drill log

- (none yet)
