# Importing data

Four sources, one pipeline.

1. **Excel**: the owner's existing sheet (one-off migration, may be re-run while the sheet is still being filled).
2. **RefAssist feedback PDFs** (`refassist_pdf`): the forms described in `FORMS.md`. Machine-readable, and they carry date, teams, class, poule, venue, result and both umpires. This is the best source for match facts and for new grades going forward.
3. **RefAssist appointments** (`refassist`, a saved web page): national competitions, and anything else only available there. No API is known, so the app must not depend on one.
4. **Tournament performance reports** (a PDF from the organiser of an international tournament): dates, times, results and written feedback for matches the sheet already made. See "Tournament report" below.

Everything goes through the same steps so that re-running an import never duplicates anything and every imported row stays auditable.

## Recommended import order

The owner has every historical feedback PDF, and the PDFs carry the match facts (date, teams, class, poule, venue, result, both umpires, coach), while the Excel carries what the PDFs lack (**cards**, the grades the sheet's formulas show, and the international tournament grades). So:

1. Import all PDFs first. They create the matches with their grades.
2. Then import the Excel. Each Excel row is matched to an existing match using the partner name (`Collega2` equals the other umpire on the PDFs), the season, and the grades (self, partner, coach, team grades are on both sides and must agree); matched rows only add cards and flag grade differences. Rows with no match (no PDF available) create new matches without date or teams, as before.
3. Import international rows and their tournament grades from the Excel (no PDFs exist for those).
4. RefAssist appointments for matches that have no form yet, and national competitions.
5. Tournament reports, after the Excel: they add to the international matches and create none.

Starting with RefAssist also works, as long as the PDFs still come before the Excel: a PDF form attaches to the RefAssist match with the same date and teams. The Excel has no dates or teams, so a row can only find its match by colleague and grades; a match without a PDF has no grades and has to be chosen by hand in the preview. An Excel run that came too early can be undone on its page and uploaded again after the PDFs.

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

7. **Tournaments** (PDF and RefAssist runs, ADR 0016): the preview proposes a tournament for the matches the run writes, from the class text, the officials on a form and the tournament cards of a page. Only what is selected on confirm is linked; undo takes it back. Matches imported earlier get the same proposals at `/tournaments/suggestions`.

Idempotency test (must exist): importing the same file twice yields zero new rows the second time.

## Excel import

- Input: an `.xlsx` uploaded in the UI at `/importeren/excel` (5 MB at most; a copy in `import/private/` is only for the owner). Read by a small in-house reader (`src/lib/server/import/xlsx/`: a bounded ZIP reader on `node:zlib` and `saxes` for the XML; `exceljs` is not used because its `unzipper` dependency has a high advisory, see ADR 0007). Read **both** cached values and formulas: the formula text (`=9/1.2`, `=(8+9+7+10)/1.2`) reveals raw points and the scale, cached values give the 10-scale grade.
- Real layout: `docs/EXCEL-LAYOUT.md`. Import only `Nationaal` and `Internationaal`; the `Totaal` sheets are derived and only used to cross-check. Either data sheet may be left out.
- Season rows (`2024/2025`) in column A switch the current season for the rows below. Match rows are those with a numeric `#` or at least a partner name. Rows numbered the same are separate matches.
- Formula parsing per grade cell: `=N/D` gives `raw_total = N`, `raw_max = D x 10`; `=(a+b+c+d)/D` gives `item_scores_json = [a,b,c,d]` and the total; a plain number or `=8` gives only `score_10`. Infer `form_version` from the source and the divider (self/partner 1.2 or 2, coach 1.5 or 2.5, teams 0.9 or 1.5; see `EXCEL-LAYOUT.md`). A formula that does not match any known divider is imported as `score_10` only and flagged.
- Empty grade cells stay empty (no `match_grade` row), never 0.
- International rows: a typed `Cijfer` shared by all rows of one competition and season is a **tournament grade** (one `tournament_grade`), not a per-match grade. A per-match `Zelf` grade is still imported as a `match_grade`.
- Discipline (outdoor/indoor) is not in the sheet: leave it null and offer a bulk-edit screen to set it for many matches at once (select, set discipline and competition).
- **Natural key for re-import**: the sheet has no dates or ids, so the stable key is `(scope, season, sheet row position within the season, partner name)`, stored as `external_id = "excel:<scope>:<season>:<seq>:<n-th row with that seq>"`. Inserting a row in the middle of the sheet will shift positions: the preview must show such rows as updates with a diff and let the owner decide, never silently overwrite.
- Importing the unchanged sheet twice yields zero changes. Importing the sheet after adding rows at the end yields only the new rows.
- Verification: after import, recomputed match count, card totals and per-source averages must equal the sheet's `Totaal` values, except where the sheet's own formula is wrong (see layout doc); the test documents each known exception.

### Excel import (built, `docs/decisions/0007-excel-importer.md`)

Open `/importeren/excel`, choose the `.xlsx` and press "Voorbeeld maken". The sheets `Nationaal` and `Internationaal` are imported. Either may be left out: nothing imported from it before is changed or removed, and the preview says which sheet it did not find (a misspelled name shows up that way). Every non-empty row of every sheet (the `Totaal` sheets included) is kept as an `import_row`, so the report can run from the database alone. Limits, checked before anything is parsed: `.xlsx` name, ZIP signature, 5 MB, at most 200 ZIP entries, 50 MB declared uncompressed (read from the central directory, before inflating), no macros, no external links, no DOCTYPE, 5,000 rows a sheet, 60 columns. A refused file gives a Dutch message and writes nothing. A workbook with neither data sheet is refused, and so is a data sheet that lacks a header label (the message names the label).

1. **Rows.** `external_id = excel:<scope>:<season>:<seq>:<n>`. A row before any season row, or without a usable season, is a failed row with a code (`no_season`, `bad_season`, `not_a_match_row`), kept raw, never half-imported. Grades follow the grammar above (`excel/grades.ts`); a formula whose result differs from the cached value keeps the cached score, drops the form data and is flagged. A typed national `Cijfer` that is not the mean of the grades is flagged `cijfer_not_reproducible` and kept as `legacy_overall_grade`.
2. **New matches** have `source = 'excel'`, `status = 'played'`, integer cards (a blank cell is NULL plus a flag, never 0), the partner, and NULL date, kick-off, teams, venue and discipline. International rows add countries (trimmed), competition (scope `international`) and category. One `match_revision` (reason `import`) per created or changed match.
3. **Tournament grade.** One `tournament_grade` per international competition and season when the `Cijfer` is typed identically on all its typed rows; differing values create none and are listed.
4. **Linking to PDF matches.** A row is linked by default to a match from another source with the same season, the same partner and agreeing grades (within 0.05, at least one shared source) when that match is the only candidate and no other row wants it. Otherwise it becomes a new match and is listed as a decision; weaker candidates are offered as a choice. The colleague does not have to be spelled the same: 'x. surname' on a match, a first name alone or a surname alone in the sheet count as possibly the same person. A linked row only fills NULL cards and the grade sources the match lacks; PDF grades stay, differences are flagged with both numbers.
5. **Partner names** resolve through `person` and `person_alias`; variants in case and spacing silently, typos are offered on the review screen (default: a new person), "zelfde als" stores an alias, `(blank)` is ignored. Typos between two new names inside one file are only reported as a warning.
6. **Re-import** compares the sheet now, the sheet at the last import and the database (three-way): an unchanged cell never overwrites an edit made in the app, a changed cell is an update with a diff and a revision, a blank cell never deletes. A row whose partner changed under an existing key is held (a row was inserted above it); `row.<ref>=apply` writes it. A run that changes many existing rows shows a warning. Importing the same file again changes nothing and closes at once.
7. **Undo** soft-deletes what the run created (matches, grades, tournament grades, the attachment), restores what it filled or replaced and withdraws its aliases; it refuses in Dutch when a match of the run was changed afterwards, bulk edits included.
8. **Bulk edit** (`/wedstrijden/bulkbewerken`): filter by season, scope, source and "no discipline yet", select matches and set discipline and/or competition in one transaction (a revision per match, one `match.bulk_edit` audit row).
9. **Report** (`/importeren/excel/<run>/rapport`): the numbers recomputed from the database next to the stored `Totaal` values (ok, differs, known exception, not found). The known exceptions are the hard-coded `AVERAGE(Nationaal!B3:B21)`, the `(blank)` partner and the international average that counts every match instead of each tournament grade once.

Tests use workbooks written in code (`tests/helpers/xlsx.ts`, `tests/helpers/excel-fixture.ts`), never the owner's file.

## Feedback PDF import (built, `docs/decisions/0006-import-pipeline.md`)

Open `/importeren`, choose one or many PDFs (a phone's file picker works; up to 300 files, 2 MB each) and press "Voorbeeld maken".

1. Each file is hashed and read (text layer, see `FORMS.md`): header fields, the people block, and the selected (bold) option per item. Item scores and the 10-scale grade are computed. A file that is not one of the known forms, is a scan, is damaged, or has an item without exactly one selected option becomes a **failed row** with a reason (`not_a_pdf`, `unreadable`, `unknown_form`, `option_missing`, ...). It is never half-imported: no attachment, match, grade or person. Every file, failed or not, is kept as an `import_row` with what was read.
2. Readable originals are stored under their hash in the attachments folder (`ATTACHMENTS_DIR`); the `attachment` row is created on confirmation.
3. The preview runs the real import and rolls it back. It shows, per file, what will happen (added, updated, skipped, already imported, failed) and why, and per match: new or existing, veld/zaal, cards unknown, warnings (unknown discipline, differing header facts between forms, shoot-out result).
4. The match is identified by `(start, home team, away team)`; unknown means a new match (`source = 'refassist_pdf'`, `status = 'played'`, scope `national`, season from the date, competition = the printed class), known means the forms are added to it and only empty fields are filled. One `match_grade` per form: item scores keyed by item code, free text, `submitted_at`, author, original attached. Discipline: a bracket starting with `Hal` is **indoor**, containing `veld` is **outdoor**, anything else stays empty and is flagged. **Cards stay unknown (NULL), never 0**; `/wedstrijden/kaarten-aanvullen` lists those matches, to fill in or to set "geen kaarten".
5. **Names**: partner and coach become `person` records, teams `team` records. A name that looks like an existing one is offered as "same as ..." in the preview; the default is a new record; a choice is remembered as an alias (`person_alias`, `team_alias`).
6. **Linking to Excel rows**: for a match not found by key, existing matches of the same season without a start time (the Excel rows) are offered, ranked by partner and by grades that agree (a match entered by hand also by date plus both teams, and it stays offered to later forms with the same start after it was linked), with a table of both grades and the cards from the sheet. The default is always a new match; linking needs the owner's choice. When a grade of the same source differs, both numbers are shown and the existing one is kept unless "vervangen" is chosen. A hand-entered match that is linked while still scheduled or cancelled becomes played; an undo restores its status.
7. **Confirm** writes everything in one transaction (one savepoint per match), with a `match_revision` (reason `import`) per change and an `audit_log` row. **Re-uploading the same PDF changes nothing** (the file is reported as already imported, and the run is closed at once); the same form re-exported with other bytes but the same scores adds nothing either.
8. **Undo** on the run page hides what the run added and puts back what it filled or replaced; teams and people remain. It refuses when a match of the run was changed since (for example cards were entered), so nothing the owner typed is hidden.

**Notes** (ADR 0014): the free text of a form is stored as the `match_note` of its source, with author and date. A form without text never blanks a note. A note the owner edited by hand that differs from the form is shown next to it on the preview and kept unless "vervangen" is chosen.

Tests use PDFs generated in code (`tests/helpers/refassist-pdf.ts`), never the owner's real files. To compare the reader with real files, run `npm run pdf:check -- <folder>`: it prints one line per file and a summary (counts per kind, template, season, discipline), with no names unless `--names`.


## Tournament report (built, `docs/decisions/0017-tournament-report-import.md`)

Open `/importeren/toernooirapport`, choose the performance report of one tournament (a PDF) and press "Voorbeeld maken".

1. Read from the report: event, place, dates, "Entered By", the overall mark, the "Notes" text and the "Match Assignments" table (competition, match, date and time, result, role). Every row is kept as an `import_row`, the original is stored like a feedback form.
2. **Only assignments as U1 or U2** are used; the others are listed and skipped.
3. Each is matched to an **existing international match** by the pair of countries (the report's three-letter codes against the sheet's names, in either order; a fourth letter is a second side, `BELB` = `BEL`), and by age group and gender from the class texts when two matches share a pair. Candidates are the matches of the season of the tournament's first day, without a date or with that date. No match, or more than one that fits, is for the owner to choose in the preview; "Niet importeren" leaves a row out. A choice is remembered on the next upload.
4. **Empty fields are filled**: date, start time (only for a place ending in `NED`, as Europe/Amsterdam time), score (turned round when the match lists the countries the other way; a shoot-out is not part of the score) and the tournament day when the match is in a tournament. A match with another date gets nothing. The season stays.
5. **The "Notes" text becomes the umpire coach's note** on every international match of the same competition and season, also matches the report does not list. A different note already there is shown next to it and kept unless "vervangen" is ticked.
6. **The report's mark is not imported.** The preview shows it next to the stored tournament grade.
7. Confirm, discard and undo work as for the other imports. Uploading the same report again changes nothing and closes the run at once.

Tests use PDFs generated in code (`tests/helpers/report-pdf.ts`).

## RefAssist import

Decided 2026-12-23 from saved copies of the owner's appointments page ("Aanwijzingen"), seasons 2025-2026 and 2026-2027. Built (`docs/decisions/0009-refassist-import.md`): upload at `/importeren/refassist`. It was built from this description, so check the first preview of a real page.

RefAssist has no known API and the appointments page has no export button. **Route: the owner saves the page in the browser and uploads the `.htm` file** (at most one season per file). No credentials are involved and nothing talks to RefAssist from the server.

### How the owner gets the file

1. Log in to RefAssist and open the appointments page.
2. Pick a season in the dropdown (the sample offers 2018-2019 to 2026-2027) and wait for the list to load.
3. Save the page (Ctrl+S, "Webpage, complete") and upload only the `.htm` file. The `_files` folder is not needed.

Saving after switching season works: the 2025-2026 copy holds that season's 54 cards, the same number as on the page's "Alle" button. Compare that number with the preview before importing.

### What a card holds

One `div.card-assignment` per appointment. A match card:

| Page | Field | Notes |
| --- | --- | --- |
| `data-matchid` | `external_id` | Numeric RefAssist id, unique per match card |
| `.ca-teams` (two texts around "vs") | home, away team | Resolved through `team` and `team_alias`; unknown names are decisions in the preview |
| `.ca-meta` | date, kick-off | Dutch form `zo 13 dec 2026` and `18:30`, read as `Europe/Amsterdam`; the season follows the date |
| `.ca-footer-role` | role, discipline | `Scheidsrechter` or `Scheidsrechter 2` gives `umpire`, `Reserve scheidsrechter` gives `reserve`; `Veld` is outdoor, `Zaal` is indoor |
| Field "Accommodatie" | venue | First line is the name; the address lines stay in the raw row |
| Field "Poules" | competition, class | Like `Heren - 2e klasse - C`: the trailing pool letter is dropped |
| Field "Collega's" | partner | Initial and surname only (`x. surname`), comma separated. **The first name is the umpire partner** (confirmed on four cards); the others stay in the raw row |

The page has **no cards, grades, result or competition scope**.

**Tournament cards** are a second type (three in 2025-2026). They have no `data-matchid`, one title instead of two teams, a date range, a "Locatie" field, no discipline, no colleagues, and sometimes a status "Kandidatuur aanvaard".

**Tournament cards are skipped and create nothing.** The individual matches the owner umpired have their own match cards (the three NK O14 pool-phase matches of 20 June 2026) and are imported like any other. A tournament card without match cards on its dates means the owner did not umpire there (the NK O14 halve-finals weekend), so nothing is asked. The card is kept as a raw row and only supplies the tournament name for match cards inside its date range. A season-long card such as "Oefenwedstrijden (los) nationale teams" names no tournament.

### Competition and round

A cup or championship is one competition per season, and the round is stored separately on the match (`match.round`, nullable text, shown and editable in the match form and kept in revisions).

| "Poules" text | Competition | Round |
| --- | --- | --- |
| `Dames - Silver Cup Dames  Ronde 4 - D` | Silver Cup Dames | Ronde 4 |
| `Dames - Gold Cup Dames Halve finales - A` | Gold Cup Dames | Halve finales |
| `Meisjes O14 - Poulefase - A`, inside the card "NK O14 Poulefase" | NK Meisjes O14 | Poulefase |
| `Heren - 2e klasse - C` | Heren - 2e klasse (a league keeps the whole text, as the PDF import names it) | none |

The preview shows the split and lets the owner correct it. Statistic 22 in `STATISTICS.md` lists the rounds done per tournament.

### Parser rules

- Only the fields above are extracted. **The uploaded file is never stored**, unlike PDF and Excel originals: it holds a request-verification token and account ids. `import_row.raw_json` keeps the extracted card fields only, and nothing from outside the cards is read or logged.
- Read cards by the class names above and match fields by their label. A page with no cards, or a match card missing id, teams or date, is refused or failed with a reason, never half-imported.
- Same limits and behaviour as the other imports: size cap (2 MB), preview, confirm, undo, idempotent re-upload.
- HTML needs a real HTML parser (`saxes` reads XML only), so the build adds one dependency.
- Tests use pages generated in code with fictional names, never a saved real page.

### Matching

In this order, all shown in the preview:

1. `(source = 'refassist', external_id)`.
2. An existing match (from a PDF or entered by hand) with the same date, home and away team: fill empty fields only, add no duplicate. Most district matches should land here if the PDFs are imported first.
3. An Excel row without date or teams: candidates by season and partner (initial and surname against the full name). There are **no card counts to compare**, and Excel matches have no discipline until it is set in bulk edit, so several candidates are likely. The owner confirms each link; the default is a new match.
4. Otherwise a new match: `status = 'played'` for a past date, `'scheduled'` for a future one, cards NULL.

**Reserve appointments** are listed in the preview and skipped by default: statistics count every `played` match in any role. A new card with an unrecognised role or marker (which may mean cancelled) is skipped the same way until the owner includes it.

A matched card whose date, kick-off, venue, round, status, team, partner, discipline or role differs from the match lists the difference; it is written only when the owner asks for it.

**Cancelled appointments disappear from RefAssist** without a trace. When a later upload of the same season no longer holds a match that was imported as `scheduled`, the preview lists it and offers to set it to `cancelled`. Nothing is changed or deleted without that choice. A partial or filtered page must not cancel anything by itself.

A partner written as initial and surname is offered as "same as" an existing person; the choice is stored as a `person_alias`. The other way round, a full name from a PDF or the sheet that fits exactly one person known only as 'x. surname' is pre-selected as that person on the preview, where the owner can change it. Nothing is merged without being shown (ADR 0007).

A competition is reused by name (see Pipeline step 2). For a new one the preview asks for the scope (national, district, other), because the page does not say and national is the reason for this import.

### Routes not chosen

- **Copy-paste of the page text**: the cards are not a table, and the paste loses the match id. A fallback only if saving the page stops working.
- **Script or bookmarklet in the owner's logged-in browser**: saves a few clicks for nine seasons, but is more to maintain. Reconsider only if saving pages proves tedious.
- **Server-side login or scraping with the owner's password**: not allowed.

The owner should check RefAssist's terms of use; saving a page of one's own appointments is the least intrusive route.

### Still to check on real pages

- What an upcoming appointment card looks like: the owner had none when the samples were saved. Unrecognised roles or markers are flagged, not guessed.
- Cup matches imported from PDFs before this was built carry the round inside the competition name; the owner moves them with a preview at `/competities/splitsen`. New PDF imports use the same split.
- Whether team and class names are spelled as on the PDFs (otherwise aliases are needed on the first run).
- The match-details dialog (opened per card) is not part of this route.
