# Data model

**Status: revised after inspecting the owner's Excel** (see `EXCEL-LAYOUT.md`). The sheet turned out to be a performance/feedback tracker (grades, cards, partner), not a log with dates and teams. Fields that the Excel lacks (date, venue, teams, discipline) are nullable and expected to be filled from RefAssist or later manual entry.

## Principles

- UUID (v7) primary keys, generated client or server side, so offline entry and imports are idempotent.
- Every table: `id`, `created_at`, `updated_at`, `deleted_at` (nullable). Rows are never physically deleted.
- Every change to a match (including its grades) inserts a `match_revision` row with a full JSON snapshot.
- `audit_log` is append-only (login, import, export, settings changes).
- Imported rows keep provenance: `source` (`excel`, `refassist`, `manual`) and `external_id`.
- A grade that was not given is **absent** (no row / null), never 0.
- Time as UTC instant plus local date; money as integer cents; enums as text with CHECK constraints.

## Entities

### user, session
As in `SECURITY.md`: `user(id, email, password_hash, totp_secret_encrypted, totp_enabled, last_login_at)`, `session(id=hash, user_id, expires_at, last_seen_at, ...)`.

### season
`id, label ('2026-2027'), start_date, end_date`. The sheet writes `2026/2027`; the importer normalises. Unique on label.

### competition
`id, name ('Master World Cup', 'Jongens O14 - Topklasse'), scope ('national'|'international'|'district'|'other'), discipline ('outdoor'|'indoor'|null), season_id (nullable: a tournament can span seasons), external_ref (RefAssist id), notes`. National competitions arrive later from RefAssist.

The competition record for statistics is the class without poule (`Jongens O14 - Topklasse`); the poule is stored on the match only.

### team
`id, name (exact RefAssist team name, e.g. 'Klein Zwitserland JO14-1'), club_name ('Klein Zwitserland'), team_code ('JO14-1'), country (for international sides), external_ref`. Statistics count per exact team and can roll up to the club. plus `team_alias(team_id, alias)`. Both national clubs and national sides live here; international matches reference two teams or two countries (see match).

### venue
`id, name, city, country, distance_km_from_home (optional), external_ref`.

### person
`id, display_name, normalized_name, notes`. Partner umpires; unique-ish on normalized name with a merge tool.

### match
```
id, season_id, scope ('national'|'international'),
seq_in_season            -- the '#' column; not unique (two rows numbered 2 exist)
discipline               -- 'outdoor'|'indoor'|null (the sheet mixes both without a marker; filled later)
match_date (local date, nullable), kickoff_at (UTC, nullable)
competition_id (nullable), category (text, nullable: 'Mens O50', 'Ladies U18')
home_team_id, away_team_id (nullable)
home_country, away_country (text, nullable; international rows, from Country1/Country2)
venue_id (nullable), hall_or_pitch (text, e.g. 'Hal X2'), class_label (text, e.g. 'Jongens O14 - Topklasse'; this is the competition for statistics), poule (text, shown but ignored in statistics)
partner_id -> person (nullable)           -- 'Collega2'
role ('umpire'|'reserve'|'video'|'other', default 'umpire')
cards_green, cards_yellow, cards_red      -- integers >= 0, NULL = unknown (the PDFs do not contain cards; only the Excel or manual entry does). Unknown is not zero.
home_score, away_score (nullable)
fee_cents, travel_km, travel_cost_cents (nullable; not in Excel)
status ('played'|'scheduled'|'cancelled'), notes
source, external_id                       -- unique together when external_id is set
legacy_overall_grade (real, nullable)     -- the sheet's 'Cijfer' as imported, for verification only
```

### match_grade
One row per grade source per match, because up to five exist and more may come.
```
id, match_id,
source ('self'|'partner'|'coach'|'home_team'|'away_team'|'other'),
score_10 (real)                   -- the grade on the 10 scale (stored, always present)
form_version ('v1_1to3'|'v2_1to5'|null),   -- which feedback form was used
item_scores_json (nullable)       -- e.g. [3,4,4,3] when known
raw_total (real, nullable), raw_max (real, nullable),    -- e.g. 16 of 20
note (free text 'toelichting'), submitted_at, author_name (nullable), attachment_id (nullable, the original PDF),
UNIQUE(match_id, source)
```
Conversion (from the owner's formulas): `score_10 = raw_total / raw_max x 10`, where `raw_max = items x top score`. Items per form: self 4, partner 4, coach 5, home/away team 3. Top score: 3 (old form) or 5 (new form). When a grade is entered as a plain number, only `score_10` is set. Item names are known (see `FORMS.md`): self/partner: Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid, Samenwerken; coach: those four plus Positionering; teams: Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid. Store `item_scores_json` as an object keyed by item code, e.g. `{"wedstrijdmanagement":4,...}`, and keep the item list in a `form_item` table so it can change per form version.

### tournament_grade
International matches only get **one grade per tournament**, not per match (the Excel types the same value, e.g. 7.4, on every match row of the tournament).
```
id, competition_id, season_id, source ('tournament_committee'|'other'), score_10, note, UNIQUE(competition_id, season_id, source)
```
The importer detects an international tournament (same competition and season) whose rows share one typed `Cijfer` and creates one `tournament_grade` instead of per-match grades; `match.legacy_overall_grade` still keeps what the sheet showed. Statistics count a tournament grade once per tournament, never once per match.

### attachment
`id, sha256, filename, mime, size, stored_path, source ('refassist_pdf'|'excel'|...), created_at`. Original PDFs and spreadsheets are kept forever on the data volume (hash-addressed, included in backups and in the full export). Content is personal data of the owner and others: never in git, never served without login.

### match_revision
`id, match_id, revision_no, snapshot_json (match + grades), changed_at, changed_by, reason ('create'|'edit'|'import'|'restore')`.

### import_run / import_row
`import_run(id, source, filename, file_sha256, started_at, finished_at, rows_total, rows_created, rows_updated, rows_skipped, rows_failed)`;
`import_row(id, run_id, sheet, row_no, raw_json, status, match_id, error)`. Raw rows kept forever.

### audit_log
`id, at, user_id, action, entity, entity_id, detail_json, ip_hash`.

## Statistics
The full specification is in `STATISTICS.md`. The paragraph below is the short version.


From the sheet: number of matches; average overall grade; average per source (self, partner, coach, home team, away team); green/yellow/red/total cards and cards per match; partner frequency; for international: matches per country, per competition, per category, per partner.
New: all of the above per season and over time (trend of grade per season), national vs international, outdoor vs indoor once known, grade difference self vs others (calibration), cards per match by competition, and once dates/venues exist: monthly load, travel and fees.
For international: average of tournament grades (one per tournament), not per match. Note the sheet's overall average formula only covers part of the rows (see `EXCEL-LAYOUT.md`); the app computes over all matches.

## What "stored forever" means technically

1. No physical deletes (`deleted_at`), revisions for matches and grades, append-only audit log, raw import rows kept.
2. Additive migrations only; destructive migrations need an explicit export and an ADR.
3. Continuous off-site replication (Litestream to a versioned bucket), droplet backups, never-pruned dated snapshots.
4. Full export (CSV + JSON, including deleted rows and revisions) available in the UI.
5. Yearly restore drill documented in `DEPLOYMENT.md`.
