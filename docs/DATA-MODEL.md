# Data model

**Status: revised after inspecting the owner's Excel** (see `EXCEL-LAYOUT.md`). The sheet turned out to be a performance/feedback tracker (grades, cards, partner), not a log with dates and teams. Fields that the Excel lacks (date, venue, teams, discipline) are nullable and expected to be filled from RefAssist or later manual entry.

## Principles

- UUID (v7) primary keys, generated client or server side, so offline entry and imports are idempotent.
- Every table: `id`, `created_at`, `updated_at`, `deleted_at` (nullable). Rows are never physically deleted.
- Every change to a match (including its grades) inserts a `match_revision` row with a full JSON snapshot.
- `audit_log` is append-only (login, import, export, settings changes).
- Imported rows keep provenance: `source` (`excel`, `refassist`, `refassist_pdf`, `manual`) and `external_id`.
- A grade that was not given is **absent** (no row / null), never 0.
- Time as UTC instant plus local date; money as integer cents; enums as text with CHECK constraints.
- All of the above is enforced by the database where SQLite can do it (CHECKs, partial unique indexes, `ON DELETE RESTRICT`, triggers); see "Constraints in the database" below and `decisions/0005-database-conventions.md`.

## What exists in the schema

The database layer (`src/lib/server/db/schema.ts`, migrations in `drizzle/`) creates: `season`, `competition`, `team`, `team_alias`, `venue`, `person`, `attachment`, `match`, `match_grade`, `tournament_grade`, `match_revision`, `audit_log`.

Tournaments (migration `0011_tournaments`, ADR 0016) add `tournament`, `tournament_day` and `tournament_day_note`, and `match.tournament_id` and `tournament_day_id`: 26 tables in all.

The auth step (migration `0002_auth_tables`) adds `user`, `session` and `recovery_code`. The import step (migration `0003_import_pipeline`, triggers in `0004_import_raw_rows_kept`) adds `import_run`, `import_row` and `person_alias`. Season and competition management (migration `0005_season_competition_management`, ADR 0008) adds `venue_alias`, `competition.level`, `class_group` and `archived_at`, and `merged_into_id` on `team` and `venue`: 19 tables. The RefAssist import (migration `0006_match_round`, ADR 0009) adds `match.round`. Feedback notes (migrations `0007_feedback_notes` and the insert-only `0008_feedback_notes_backfill`, ADR 0014) add `match_note` and `tournament_note`: 21 tables in all. Typed feedback (migration `0009_feedback_entries`, triggers in `0010_feedback_entry_triggers`, ADR 0015) adds `feedback_entry` and `feedback_entry_revision`: 23 tables in all.

Still to come with their own steps: `form_item` (form import). `audit_log.user_id` and `match_revision.changed_by` stay plain text columns without a foreign key, because SQLite cannot add one without rebuilding the append-only tables.

Every table has `id` (UUID v7 as text), `created_at`, `updated_at` (ISO 8601 UTC, set by default and by the repository) and `deleted_at`.

## Entities

### user, session, recovery_code
All three follow the conventions of ADR 0005 (UUID v7 `id`, `created_at`, `updated_at`, `deleted_at`, named CHECKs, `ON DELETE RESTRICT`). Design in `SECURITY.md` and `decisions/0003-auth.md`.

- `user(id, email, password_hash, totp_secret_encrypted, totp_enabled, totp_last_step, last_login_at)`. Email is stored trimmed and lowercase (CHECK) and is unique among live rows. `password_hash` is an argon2id string (CHECK `$argon2id$%`). `totp_secret_encrypted` is AES-256-GCM ciphertext (`v1:` prefix), never the base32 secret. `totp_enabled = 1` requires a secret. `totp_last_step` is the last accepted TOTP time step, used to reject a replayed code. Only the owner CLI creates users.
- `session(id, user_id, token_hash, state, absolute_expires_at, last_seen_at, device_label)`. `id` is its own UUID v7; `token_hash` is the SHA-256 of the cookie token (64 lowercase hex, unique), the token itself is never stored. `state` is `pending` (password done, 15 minutes) or `active` (second factor done). Idle expiry is computed from `last_seen_at` (30 days), absolute expiry from `absolute_expires_at` (90 days). Revoking or rotating sets `deleted_at`; rows are kept. `device_label` is a coarse label such as "Chrome op Android", never the raw user agent.
- `recovery_code(id, user_id, code_hash, used_at)`. `code_hash` is a keyed hash (64 hex), unique among live rows. A used code gets `used_at`; regenerating the set soft-deletes the old rows.

### season
`id, label ('2026-2027'), start_date, end_date`. The sheet writes `2026/2027`; the importer normalises. Unique on label (format `YYYY-YYYY`, checked). `start_date` and `end_date` are optional local dates.

### competition
`id, name ('Master World Cup', 'Jongens O14 - Topklasse'), scope ('national'|'international'|'district'|'other'), discipline ('outdoor'|'indoor'|null), season_id (nullable: a tournament can span seasons), external_ref (RefAssist id), notes, level, class_group, archived_at`. A competition is one row per season. National competitions are entered by hand (`/competitions`) until a RefAssist import exists. `level` is free text and `class_group` one of `O8` to `O18`, `Heren`, `Dames`, `Master`; both are optional, validated in code, and go before what the name says in the statistics. An archived competition is no longer suggested by the match form (the newest season that has its name decides); its matches count everywhere.

The competition record for statistics is the class without poule (`Jongens O14 - Topklasse`); the poule is stored on the match only.

### team
`id, name (exact RefAssist team name, e.g. 'Klein Zwitserland JO14-1'), club_name ('Klein Zwitserland'), team_code ('JO14-1'), country (for international sides), external_ref`. Statistics count per exact team and can roll up to the club. plus `team_alias(team_id, alias)`. Both national clubs and national sides live here; international matches reference two teams or two countries (see match). A merged duplicate keeps its row with `deleted_at` and `merged_into_id` (plain text, no foreign key).

### venue
`id, name, city, country, distance_km_from_home (optional), external_ref, merged_into_id`, plus `venue_alias(venue_id, alias)`, unique per venue among live rows.

### person
`id, display_name, normalized_name, notes`. Partner umpires and coaches; unique-ish on normalized name with a merge tool. `normalized_name` is the name without case, accents and extra spaces (`normalizeName` in `src/lib/names.ts`).

### person_alias
`id, person_id, alias, normalized_alias`. Another spelling of a person, learned from a choice in the import preview. `normalized_alias` is unique among live rows, so one spelling points at one person.

### match
```
id, season_id (required), scope ('national'|'international'),
seq_in_season            -- the '#' column; not unique (two rows numbered 2 exist)
discipline               -- 'outdoor'|'indoor'|null (the sheet mixes both without a marker; filled later)
match_date (local date, nullable), kickoff_at (UTC, nullable)
competition_id (nullable), category (text, nullable: 'Mens O50', 'Ladies U18')
home_team_id, away_team_id (nullable)
home_country, away_country (text, nullable; international rows, from Country1/Country2)
round (text, nullable; the round of a cup or championship), venue_id (nullable), hall_or_pitch (text, e.g. 'Hal X2'), class_label (text, e.g. 'Jongens O14 - Topklasse'; this is the competition for statistics), poule (text, shown but ignored in statistics)
partner_id -> person (nullable)           -- 'Collega2'
role ('umpire'|'reserve'|'video'|'other', default 'umpire')
cards_green, cards_yellow, cards_red      -- integers >= 0, NULL = unknown (the PDFs do not contain cards; only the Excel or manual entry does). Unknown is not zero.
home_score, away_score (nullable)
fee_cents, travel_km, travel_cost_cents (nullable; not in Excel)
status ('played'|'scheduled'|'cancelled'), notes
source ('excel'|'refassist'|'refassist_pdf'|'manual', default 'manual'), external_id
                                          -- (source, external_id) unique when external_id is set, also for soft-deleted rows
legacy_overall_grade (real, nullable)     -- the sheet's 'Cijfer' as imported, for verification only
```

### match_grade
One row per grade source per match, because up to five exist and more may come.
```
id, match_id,
source ('self'|'partner'|'coach'|'home_team'|'away_team'|'other'),
score_10 (real)                   -- the grade on the 10 scale (stored, always present, 1 to 10)
form_version ('v1_1to3'|'v2_1to5'|null),   -- which feedback form was used
item_scores_json (nullable)       -- JSON array (e.g. [3,4,4,3]) or object keyed by item code, when known
raw_total (real, nullable), raw_max (real, nullable),    -- e.g. 16 of 20; both set or both NULL, 0 <= raw_total <= raw_max, raw_max > 0
note (old free text, kept but no longer written: see match_note), submitted_at, author_name (nullable), attachment_id (nullable, the original PDF),
one live row per (match_id, source): unique where deleted_at IS NULL, so a soft-deleted grade can be replaced
```
A grade that was not given has no row. `score_10` is never 0 and never NULL.
Conversion (from the owner's formulas): `score_10 = raw_total / raw_max x 10`, where `raw_max = items x top score`. Items per form: self 4, partner 4, coach 5, home/away team 3. Top score: 3 (old form) or 5 (new form). When a grade is entered as a plain number, only `score_10` is set. Item names are known (see `FORMS.md`): self/partner: Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid, Samenwerken; coach: those four plus Positionering; teams: Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid. `item_scores_json` is either an array in form order (the Excel formulas, e.g. `[3,4,4,3]`) or an object keyed by item code (the PDFs, e.g. `{"wedstrijdmanagement":4,...}`); the database accepts both and the importers decide. The item list will live in a `form_item` table (deferred) so it can change per form version.

### match_note and tournament_note
Free-text feedback, apart from the grades, so a note needs no grade (ADR 0014).
```
match_note: id, match_id, source (as match_grade), body ('' = cleared), author_name, authored_at, edited_at (set when typed by hand)
            one live row per (match_id, source)
tournament_note: id, competition_id, season_id, body (not empty)
            one live row per (competition_id, season_id); a change soft-deletes and inserts
```

### tournament_grade
International matches only get **one grade per tournament**, not per match (the Excel types the same value, e.g. 7.4, on every match row of the tournament).
```
id, competition_id, season_id (required), source ('tournament_committee'|'other'), score_10 (1 to 10), note
one live row per (competition_id, season_id, source): unique where deleted_at IS NULL
```
The importer detects an international tournament (same competition and season) whose rows share one typed `Cijfer` and creates one `tournament_grade` instead of per-match grades; `match.legacy_overall_grade` still keeps what the sheet showed. Statistics count a tournament grade once per tournament, never once per match.

### Manual entry (the match form)
`/matches/new` and `/matches/<id>/edit` write through the match repository, one transaction per post. The browser makes the UUID v7 of a new match, so a repeated post writes nothing. New rows have source `manual`. The season follows the date (1 August to 31 July). Cards and score are NULL unless the match is `played`; on an edit, empty stays NULL, only changed fields are written, and columns the form does not show (kickoff, venue, poule, role) are left alone. A match with grades cannot go back to `scheduled`, and a date cannot disagree with a stored kickoff. An edit page posts the revision it was loaded with: a save that would change something after a newer revision is refused. An international match gets no per-match grade here, only the tournament grade: a changed value soft-deletes the old row and inserts a new one, and an untouched pre-fill writes nothing. Because linking a PDF fills the kickoff and with it the date, the PDF importer only offers a dated match to forms of that same date. A manual match is offered when date and both teams agree, even without partner or grade, and again to later forms with its kickoff after it was linked (it keeps its own team spellings); linking is always the owner's choice.

### tournament, tournament_day, tournament_day_note
tournament: id, name, season_id, discipline (nullable), scope, venue_id (nullable), competition_id (nullable; one live tournament per competition and season)
tournament_day: id, tournament_id, day_date (one live day per date)
tournament_day_note: id, tournament_day_id, body (not empty; one live note per day, a changed text soft-deletes the old row)

`match.tournament_id` and `tournament_day_id` are nullable foreign keys (ADR 0016), and part of match snapshots. The international tournament grade and note are read through the tournament's competition and season, never copied.

### feedback_entry
`id, entry_date, from_kind ('self'|'coach'|'colleague'|'team'|'other'), from_name (optional), type ('top'|'tip'|'remark'), item (one of the five form items, or null), match_id (optional), text (not blank), point_status ('open'|'in_progress'|'done'|null)`. Feedback the owner typed; it has no grade and never enters a grade or a statistic. `entry_date` is its own local date, not necessarily the match's. A `point_status` is allowed on a tip only (CHECK) and makes it a development point. The link to a match stays when that match is soft-deleted. Delete sets `deleted_at`.

### feedback_entry_revision
`id, entry_id, revision_no, snapshot_json, changed_by, reason ('create'|'edit'|'delete'|'restore')`. One row per change of an entry, in the same transaction; unique per `(entry_id, revision_no)`. `snapshot_json` is `{"version":1,"entry":{...}}`, keyed by SQL column name. Append-only like `match_revision`.

### attachment
`id, sha256, filename, mime, size_bytes, stored_path, source ('refassist_pdf'|'excel'|'manual'|'other')`. `sha256` is unique among live rows. Original PDFs and spreadsheets are kept forever on the data volume (hash-addressed under `ATTACHMENTS_DIR`, `pdf/ab/cd/<sha256>.pdf` and `xlsx/ab/cd/<sha256>.xlsx`; not part of the database snapshots, so copy the folder off the server with them (`DEPLOYMENT.md`), included in the full export). The row is created when an import is confirmed; undoing the import soft deletes it. Content is personal data of the owner and others: never in git, never served without login.

### match_revision
`id, match_id, revision_no, snapshot_json, changed_by, reason ('create'|'edit'|'delete'|'restore'|'import')`. `created_at` is the time of the change. `revision_no` is 1, 2, 3... per match and unique per match.

`snapshot_json` is `{"version":1,"match":{...},"grades":[...],"notes":[...]}`: the full `match` row and all its `match_grade` and `match_note` rows (snapshots from before the notes have no `notes`), including soft-deleted grades (flagged by `deleted_at`), keyed by SQL column name. `reason`: `create` for a new match, `edit` for a field change or any grade or note change (add, change, soft-delete), `delete` for a soft delete, `restore` for an undo, `import` is used by the importers for every change they make (including restoring a match an undone run had hidden). A no-op edit writes no revision. The revision is written in the same transaction as the change.

Restoring an earlier version (`/matches/<id>`) writes one new `restore` revision and leaves the existing ones as they are. The match fields and the live grades are set to what the chosen snapshot holds: a grade it did not have is soft-deleted, one removed since is inserted as a new row. `id`, `source`, `external_id` and `deleted_at` never change, a column the snapshot lacks is left alone, and tournament grades (not part of a snapshot) are untouched. Notes of that version come back too (ADR 0014). A deleted match must be put back first, a request made before a newer revision is refused, and restoring the current state writes nothing.

### import_run / import_row
`import_run(id, source ('excel'|'refassist'|'refassist_pdf'), format (NULL, or 'tournament_report' for a run of a tournament report under source 'refassist_pdf', ADR 0017), status ('previewed'|'applied'|'discarded'|'undone'), filename, file_sha256, started_at, finished_at, rows_total, rows_created, rows_updated, rows_skipped, rows_failed, created_by, decisions_json)`. `filename` and `file_sha256` are set for a one-file source (a spreadsheet) and empty for an upload of several PDFs. `decisions_json` is what the owner chose in the preview.

`import_row(id, run_id, sheet, row_no, source_key, raw_json, status ('pending'|'duplicate'|'failed'|'created'|'updated'|'skipped'|'undone'), match_id, error, result_json)`. One row per file (PDF) or sheet row. `source_key` is the SHA-256 of a PDF; for the Excel source it is the row's `external_id` (`excel:<scope>:<season>:<seq>:<n>`) and `sheet` is the sheet name. `raw_json` is what was read and never changes; `result_json` is the journal an undo walks back.

Raw rows are kept forever: triggers reject DELETE and replacing INSERT on both tables, and any change to `run_id`, `sheet`, `row_no`, `source_key` and `raw_json` of a row.

For the RefAssist source (ADR 0009) `source_key` is the card's match id, `raw_json` holds the extracted card fields only and the page itself is not stored. `import_row.match_id` of the applied, non-undone RefAssist runs is the ledger that finds a linked match again.

For the Excel source (ADR 0007) every non-empty row of every sheet is an `import_row`: `kind` (`match`, `failed`, `header`, `season`, `totals`) and each cell's cached value and formula text are in `raw_json`; rows of the `Totaal` sheets and structural rows are `skipped` and do not count in `rows_total`. `import_row.match_id` of the latest applied, non-undone Excel run is the ledger that finds the match again on a re-import, including a PDF-created match the row was linked to (it keeps its own `refassist_pdf` key), so there is no column on `match` for it. `tournament_grade` rows are written by the importer (source `tournament_committee`) and soft-deleted by undo. Bulk edits are ordinary match edits (`updateMatch`, reason `edit`) plus one `match.bulk_edit` audit row.

For the PDF source the match is found by `(kickoff_at, home_team_id, away_team_id)` and stored with `external_id = 'pdf:' + first 32 hex digits of SHA-256(kick-off instant, normalised home, normalised away)`. The season of an imported match is the one containing its local date: 1 August to 31 July (`seasonLabelForDate`), created when new.

### audit_log
`id, user_id, action, entity, entity_id, detail_json, ip_hash`; `created_at` is the time of the event. Append-only: triggers reject UPDATE, DELETE and an INSERT that would replace a row.

## Constraints in the database

- **Enums** are CHECK constraints built from `src/lib/enums.ts` (the same lists the forms will use). Competition scope: `national`, `international`, `district`, `other`; match scope: `national`, `international`.
- **Numbers**: grades 1 to 10; cards, scores, cents, sizes at least 0 (cards `NULL` = unknown, `0` = none); every INTEGER or REAL check also checks `typeof`, so `1.5` or `'abc'` is not accepted as a card count.
- **Dates**: `match_date` is a real `YYYY-MM-DD` date; every timestamp is `YYYY-MM-DDTHH:MM:SS[.fff]Z`. The repository derives `match_date` from `kickoff_at` in Europe/Amsterdam and rejects a mismatch.
- **Foreign keys** are all `ON DELETE RESTRICT`. Nothing cascades, because nothing is ever physically deleted.
- **Append-only**: `audit_log`, `match_revision` and `feedback_entry_revision` have BEFORE UPDATE, BEFORE DELETE and BEFORE INSERT (replace guard) triggers.
- **Soft delete**: default reads and counts leave out rows with `deleted_at`; grades of a soft-deleted match are left out of statistics reads. The repository has no hard delete.

## Statistics
The full specification is in `STATISTICS.md`. The paragraph below is the short version.


From the sheet: number of matches; average overall grade; average per source (self, partner, coach, home team, away team); green/yellow/red/total cards and cards per match; partner frequency; for international: matches per country, per competition, per category, per partner.
New: all of the above per season and over time (trend of grade per season), national vs international, outdoor vs indoor once known, grade difference self vs others (calibration), cards per match by competition, and once dates/venues exist: monthly load, travel and fees.
For international: average of tournament grades (one per tournament), not per match. Note the sheet's overall average formula only covers part of the rows (see `EXCEL-LAYOUT.md`); the app computes over all matches.

## What "stored forever" means technically

1. No physical deletes (`deleted_at`), revisions for matches, grades and typed feedback, append-only audit log, raw import rows kept.
2. Additive migrations only; destructive migrations need an explicit export and an ADR.
3. Daily database snapshots written by the app (the newest 14 are kept; only snapshot files rotate, never data), a copy before every migration, droplet backups and a manual off-site copy (ADR 0011).
4. Full export (CSV + JSON, including deleted rows, revisions, import rows and the original files) available in the UI: a ZIP from `/export` with a manifest of row counts and SHA-256 hashes. Password, TOTP, session and recovery-code secrets are left out. In the CSV files NULL is an empty unquoted field and an empty string is `""` (`decisions/0012-full-export.md`).
5. Yearly restore drill documented in `DEPLOYMENT.md`.
