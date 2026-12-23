# Importing data

Three sources, one pipeline.

1. **Excel**: the owner's existing sheet (one-off migration, may be re-run while the sheet is still being filled).
2. **RefAssist feedback PDFs** (`refassist_pdf`): the forms described in `FORMS.md`. Machine-readable, and they carry date, teams, class, poule, venue, result and both umpires. This is the best source for match facts and for new grades going forward.
3. **RefAssist** appointments: national competitions, and anything else only available there. No API is known, so the app must not depend on one.

Everything goes through the same steps so that re-running an import never duplicates anything and every imported row stays auditable.

## Recommended import order

The owner has every historical feedback PDF, and the PDFs carry the match facts (date, teams, class, poule, venue, result, both umpires, coach), while the Excel carries what the PDFs lack (**cards**, the grades the sheet's formulas show, and the international tournament grades). So:

1. Import all PDFs first. They create the matches with their grades.
2. Then import the Excel. Each Excel row is matched to an existing match using the partner name (`Collega2` equals the other umpire on the PDFs), the season, and the grades (self, partner, coach, team grades are on both sides and must agree); matched rows only add cards and flag grade differences. Rows with no match (no PDF available) create new matches without date or teams, as before.
3. Import international rows and their tournament grades from the Excel (no PDFs exist for those).
4. RefAssist appointments for matches that have no form yet, and national competitions.

## Pipeline

```
file/paste  ->  parse (source specific)  ->  normalise  ->  match to existing  ->  preview  ->  confirm  ->  write
                                                                                     (dry run)
```

1. **Parse**: a source-specific parser turns the file into raw rows. Raw rows are stored in `import_row.raw_json` and kept forever (database triggers refuse to change or delete them).
2. **Normalise**: dates to ISO and Europe/Amsterdam, team and venue names to canonical records via `team_alias` and a venue lookup, competition and season resolved or flagged as "new".

   The local competition scopes (national, district, other) are one pool per season: an import, the match form and the bulk edit reuse a competition of the same name (exact, then ignoring case, accents and spacing, in the asked scope first), archived ones included, before creating one. A tournament is looked up among tournaments only. Teams resolve by name or `team_alias`, venues by name, then `venue_alias`, so a merged-away spelling finds the surviving record (ADR 0008).
3. **Match**: a row matches an existing match by `(source, external_id)` first, otherwise by a natural key (`local_date`, home team, away team, competition). Matches found are updated only for empty fields unless the user chooses "overwrite".
4. **Preview**: the UI shows counts (new / update / unchanged / failed) and every row that needs a decision (unknown team, ambiguous match, suspicious date). Nothing is written yet.
5. **Confirm and write** in one transaction per import run, with a `match_revision` per change and an `import_run` summary. The preview is the same code run inside a transaction that is rolled back, so it cannot disagree with the write (ADR 0006).
6. **Undo**: an import run can be reverted by soft-deleting what it created and restoring revisions it changed. Nothing is physically removed.

Idempotency test (must exist): importing the same file twice yields zero new rows the second time.

## Excel import

- Input: an `.xlsx` uploaded in the UI at `/import/excel` (5 MB at most; a copy in `import/private/` is only for the owner). Read by a small in-house reader (`src/lib/server/import/xlsx/`: a bounded ZIP reader on `node:zlib` and `saxes` for the XML; `exceljs` is not used because its `unzipper` dependency has a high advisory, see ADR 0007). Read **both** cached values and formulas: the formula text (`=9/1.2`, `=(8+9+7+10)/1.2`) reveals raw points and the scale, cached values give the 10-scale grade.
- Real layout: `docs/EXCEL-LAYOUT.md`. Import only `Nationaal` and `Internationaal`; the `Totaal` sheets are derived and only used to cross-check.
- Season rows (`2024/2025`) in column A switch the current season for the rows below. Match rows are those with a numeric `#` or at least a partner name. Rows numbered the same are separate matches.
- Formula parsing per grade cell: `=N/D` gives `raw_total = N`, `raw_max = D x 10`; `=(a+b+c+d)/D` gives `item_scores_json = [a,b,c,d]` and the total; a plain number or `=8` gives only `score_10`. Infer `form_version` from the source and the divider (self/partner 1.2 or 2, coach 1.5 or 2.5, teams 0.9 or 1.5; see `EXCEL-LAYOUT.md`). A formula that does not match any known divider is imported as `score_10` only and flagged.
- Empty grade cells stay empty (no `match_grade` row), never 0.
- International rows: a typed `Cijfer` shared by all rows of one competition and season is a **tournament grade** (one `tournament_grade`), not a per-match grade. A per-match `Zelf` grade is still imported as a `match_grade`.
- Discipline (outdoor/indoor) is not in the sheet: leave it null and offer a bulk-edit screen to set it for many matches at once (select, set discipline and competition).
- **Natural key for re-import**: the sheet has no dates or ids, so the stable key is `(scope, season, sheet row position within the season, partner name)`, stored as `external_id = "excel:<scope>:<season>:<seq>:<n-th row with that seq>"`. Inserting a row in the middle of the sheet will shift positions: the preview must show such rows as updates with a diff and let the owner decide, never silently overwrite.
- Importing the unchanged sheet twice yields zero changes. Importing the sheet after adding rows at the end yields only the new rows.
- Verification: after import, recomputed match count, card totals and per-source averages must equal the sheet's `Totaal` values, except where the sheet's own formula is wrong (see layout doc); the test documents each known exception.

### Excel import (built, `docs/decisions/0007-excel-importer.md`)

Open `/import/excel`, choose the `.xlsx` and press "Voorbeeld maken". The sheets `Nationaal` and `Internationaal` are imported; every non-empty row of every sheet (the `Totaal` sheets included) is kept as an `import_row`, so the report can run from the database alone. Limits, checked before anything is parsed: `.xlsx` name, ZIP signature, 5 MB, at most 200 ZIP entries, 50 MB declared uncompressed (read from the central directory, before inflating), no macros, no external links, no DOCTYPE, 5,000 rows a sheet, 60 columns. A refused file gives a Dutch message and writes nothing. A missing sheet or header label refuses the upload and names it.

1. **Rows.** `external_id = excel:<scope>:<season>:<seq>:<n>`. A row before any season row, or without a usable season, is a failed row with a code (`no_season`, `bad_season`, `not_a_match_row`), kept raw, never half-imported. Grades follow the grammar above (`excel/grades.ts`); a formula whose result differs from the cached value keeps the cached score, drops the form data and is flagged. A typed national `Cijfer` that is not the mean of the grades is flagged `cijfer_not_reproducible` and kept as `legacy_overall_grade`.
2. **New matches** have `source = 'excel'`, `status = 'played'`, integer cards (a blank cell is NULL plus a flag, never 0), the partner, and NULL date, kick-off, teams, venue and discipline. International rows add countries (trimmed), competition (scope `international`) and category. One `match_revision` (reason `import`) per created or changed match.
3. **Tournament grade.** One `tournament_grade` per international competition and season when the `Cijfer` is typed identically on all its typed rows; differing values create none and are listed.
4. **Linking to PDF matches.** A row is linked by default to a PDF-created match with the same season, the same partner and agreeing grades (within 0.05, at least one shared source) when that match is the only candidate and no other row wants it. Otherwise it becomes a new match and is listed as a decision; weaker candidates are offered as a choice. A linked row only fills NULL cards and the grade sources the match lacks; PDF grades stay, differences are flagged with both numbers.
5. **Partner names** resolve through `person` and `person_alias`; variants in case and spacing silently, typos are offered on the review screen (default: a new person), "zelfde als" stores an alias, `(blank)` is ignored. Typos between two new names inside one file are only reported as a warning.
6. **Re-import** compares the sheet now, the sheet at the last import and the database (three-way): an unchanged cell never overwrites an edit made in the app, a changed cell is an update with a diff and a revision, a blank cell never deletes. A row whose partner changed under an existing key is held (a row was inserted above it); `row.<ref>=apply` writes it. A run that changes many existing rows shows a warning. Importing the same file again changes nothing and closes at once.
7. **Undo** soft-deletes what the run created (matches, grades, tournament grades, the attachment), restores what it filled or replaced and withdraws its aliases; it refuses in Dutch when a match of the run was changed afterwards, bulk edits included.
8. **Bulk edit** (`/matches/bulk`): filter by season, scope, source and "no discipline yet", select matches and set discipline and/or competition in one transaction (a revision per match, one `match.bulk_edit` audit row).
9. **Report** (`/import/excel/<run>/report`): the numbers recomputed from the database next to the stored `Totaal` values (ok, differs, known exception, not found). The known exceptions are the hard-coded `AVERAGE(Nationaal!B3:B21)`, the `(blank)` partner and the international average that counts every match instead of each tournament grade once.

Tests use workbooks written in code (`tests/helpers/xlsx.ts`, `tests/helpers/excel-fixture.ts`), never the owner's file.

## Feedback PDF import (built, `docs/decisions/0006-import-pipeline.md`)

Open `/import`, choose one or many PDFs (a phone's file picker works; up to 300 files, 2 MB each) and press "Voorbeeld maken".

1. Each file is hashed and read (text layer, see `FORMS.md`): header fields, the people block, and the selected (bold) option per item. Item scores and the 10-scale grade are computed. A file that is not one of the known forms, is a scan, is damaged, or has an item without exactly one selected option becomes a **failed row** with a reason (`not_a_pdf`, `unreadable`, `unknown_form`, `option_missing`, ...). It is never half-imported: no attachment, match, grade or person. Every file, failed or not, is kept as an `import_row` with what was read.
2. Readable originals are stored under their hash in the attachments folder (`ATTACHMENTS_DIR`); the `attachment` row is created on confirmation.
3. The preview runs the real import and rolls it back. It shows, per file, what will happen (added, updated, skipped, already imported, failed) and why, and per match: new or existing, veld/zaal, cards unknown, warnings (unknown discipline, differing header facts between forms, shoot-out result).
4. The match is identified by `(start, home team, away team)`; unknown means a new match (`source = 'refassist_pdf'`, `status = 'played'`, scope `national`, season from the date, competition = the printed class), known means the forms are added to it and only empty fields are filled. One `match_grade` per form: item scores keyed by item code, free text, `submitted_at`, author, original attached. Discipline: a bracket starting with `Hal` is **indoor**, containing `veld` is **outdoor**, anything else stays empty and is flagged. **Cards stay unknown (NULL), never 0**; `/matches/cards-missing` lists those matches, to fill in or to set "geen kaarten".
5. **Names**: partner and coach become `person` records, teams `team` records. A name that looks like an existing one is offered as "same as ..." in the preview; the default is a new record; a choice is remembered as an alias (`person_alias`, `team_alias`).
6. **Linking to Excel rows**: for a match not found by key, existing matches of the same season without a start time (the Excel rows) are offered, ranked by partner and by grades that agree (a match entered by hand also by date plus both teams, and it stays offered to later forms with the same start after it was linked), with a table of both grades and the cards from the sheet. The default is always a new match; linking needs the owner's choice. When a grade of the same source differs, both numbers are shown and the existing one is kept unless "vervangen" is chosen. A hand-entered match that is linked while still scheduled or cancelled becomes played; an undo restores its status.
7. **Confirm** writes everything in one transaction (one savepoint per match), with a `match_revision` (reason `import`) per change and an `audit_log` row. **Re-uploading the same PDF changes nothing** (the file is reported as already imported, and the run is closed at once); the same form re-exported with other bytes but the same scores adds nothing either.
8. **Undo** on the run page hides what the run added and puts back what it filled or replaced; teams and people remain. It refuses when a match of the run was changed since (for example cards were entered), so nothing the owner typed is hidden.

Tests use PDFs generated in code (`tests/helpers/refassist-pdf.ts`), never the owner's real files. To compare the reader with real files, run `npm run pdf:check -- <folder>`: it prints one line per file and a summary (counts per kind, template, season, discipline), with no names unless `--names`.


## RefAssist import

RefAssist is believed to have no API. Options, in order of preference:

1. **Export from RefAssist** if it offers any (Excel, CSV, PDF, iCal feed). Check its menus first: a calendar/iCal feed or an Excel export is by far the most robust. Write a parser per format.
2. **Copy-paste import**: select the appointments table in the browser, paste into a textarea in the app; parse the tab-separated text. Low tech, resilient to layout changes, no credentials involved.
3. **Browser-assisted extraction** (last resort): a small script or browser extension that runs in the owner's own logged-in browser session and reads the pages they can already see, producing the same JSON as the parsers above. Constraints: runs only on demand, only for the owner's own data, no storing of RefAssist credentials anywhere, and the owner checks RefAssist's terms of use first. Do not build server-side scraping that logs in with the owner's password.

RefAssist is where **dates, teams, venues and competitions** for the existing national Excel rows come from. Merging them into the 91 existing matches is the hard part, because the Excel has no date: propose matches by season, partner name and card counts, show candidates with confidence in the preview, and require the owner's confirmation per row. Unmatched RefAssist matches become new matches without grades.

Whichever route is chosen, the output feeds the shared pipeline above with `source = 'refassist'` and, where RefAssist exposes one, its match number as `external_id`.

Needed from the owner before building this: which RefAssist screens list the national matches, what an export looks like (one sample file or a pasted sample with names anonymised), and whether past seasons are available there.
