# ADR 0012: full export, snapshot status and restore check

Status: accepted (2026-12-24).

## Context

Data is kept forever (ADR 0002) and the app writes its own snapshots (ADR 0011). The owner could not take the data out in an open format, see whether snapshots are being written, or check a backup without restoring it.

## Decision

**Export.** `/export` has one button that sends a `POST /export/download`, behind the session check like every route. The answer is a ZIP (`Content-Disposition: attachment`, `Cache-Control: no-store`), produced one file at a time:

- `csv/<table>.csv` for every table of the database, header only when empty;
- `data.json`, `{"tables": {"<table>": [rows]}}`, the same rows;
- `attachments/<stored_path>` for every stored original an `attachment` row points to;
- `manifest.json`, written last: format version, creation time, size and SHA-256 of every other file, row count per table, the omitted columns and the originals that were `missing`, had an `invalid_path` (not read) or a `hash_mismatch` (still included).

All rows come from one `VACUUM INTO` copy, so they show one consistent state. The copy is written to `export-tmp/` next to the database (folder 0700, file 0600, no effect on Windows), removed when the download ends, fails or is cancelled, and swept at app start and by the next export when older than an hour.

**Secrets are left out.** The rows stay, these columns do not: `user.password_hash`, `user.totp_secret_encrypted`, `session.token_hash`, `recovery_code.code_hash`. The export is for reading the data elsewhere; the database snapshots remain the full copy. A test fails when a new column that looks like a secret is neither omitted nor listed as safe.

**CSV.** UTF-8 without BOM, comma, CRLF, database column names. NULL is an empty unquoted field, an empty string is `""`. Values are unchanged, so no spreadsheet formula escaping: a text starting with `=` can be run as a formula by a spreadsheet program that opens the file.

**ZIP writer in the repo** (`src/lib/server/export/zip.ts`, on `node:zlib`), no new dependency. No ZIP64: the export is refused before it starts when the data could pass 4 GiB or 65534 files.

**Audit.** Each request writes one `data.export` row (user id, hashed IP, no detail) before the export is built.

**Snapshot status.** Settings shows the date of the newest `knhb-YYYY-MM-DD.db` in the backups folder, and a warning when there is none or it is older than yesterday (Europe/Amsterdam). It reads file names only, says nothing about copies off the server, and does not count `pre-migrate` or `pre-restore` copies.

**Restore check.** `restore:verify` (`build/scripts/restore-verify.js` in the image) opens the backup and the live database read-only, runs `PRAGMA integrity_check` on the backup and compares row counts per table (`DEPLOYMENT.md`, restore drill).

## Consequences

- The ZIP holds personal data of the owner and others and is not encrypted.
- Each CSV, `data.json` and each original is held in memory as a whole while it is added, and the copy and compression block other requests for a moment. Fine for one owner at this scale.
- An aborted download leaves an audit row and a ZIP without a central directory and manifest.
- A crash during an export can leave a copy of the database, secrets included, until the next app start.
- Nothing imports or restores from the export.
