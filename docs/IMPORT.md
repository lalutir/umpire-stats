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

1. **Parse**: a source-specific parser turns the file into raw rows. Raw rows are stored in `import_row.raw_json` and kept forever.
2. **Normalise**: dates to ISO and Europe/Amsterdam, team and venue names to canonical records via `team_alias` and a venue lookup, competition and season resolved or flagged as "new".
3. **Match**: a row matches an existing match by `(source, external_id)` first, otherwise by a natural key (`local_date`, home team, away team, competition). Matches found are updated only for empty fields unless the user chooses "overwrite".
4. **Preview**: the UI shows counts (new / update / unchanged / failed) and every row that needs a decision (unknown team, ambiguous match, suspicious date). Nothing is written yet.
5. **Confirm and write** in one transaction per import run, with a `match_revision` per change and an `import_run` summary.
6. **Undo**: an import run can be reverted by soft-deleting what it created and restoring revisions it changed. Nothing is physically removed.

Idempotency test (must exist): importing the same file twice yields zero new rows the second time.

## Excel import

- Input: `.xlsx` from `import/private/` or uploaded in the UI. Parsed with a maintained library (e.g. `exceljs`). Read **both** cached values and formulas: the formula text (`=9/1.2`, `=(8+9+7+10)/1.2`) reveals raw points and the scale, cached values give the 10-scale grade.
- Real layout: `docs/EXCEL-LAYOUT.md`. Import only `Nationaal` and `Internationaal`; the `Totaal` sheets are derived and only used to cross-check.
- Season rows (`2024/2025`) in column A switch the current season for the rows below. Match rows are those with a numeric `#` or at least a partner name. Rows numbered the same are separate matches.
- Formula parsing per grade cell: `=N/D` gives `raw_total = N`, `raw_max = D x 10`; `=(a+b+c+d)/D` gives `item_scores_json = [a,b,c,d]` and the total; a plain number or `=8` gives only `score_10`. Infer `form_version` from the source and the divider (self/partner 1.2 or 2, coach 1.5 or 2.5, teams 0.9 or 1.5; see `EXCEL-LAYOUT.md`). A formula that does not match any known divider is imported as `score_10` only and flagged.
- Empty grade cells stay empty (no `match_grade` row), never 0.
- International rows: a typed `Cijfer` shared by all rows of one competition and season is a **tournament grade** (one `tournament_grade`), not a per-match grade. A per-match `Zelf` grade is still imported as a `match_grade`.
- Discipline (outdoor/indoor) is not in the sheet: leave it null and offer a bulk-edit screen to set it for many matches at once (select, set discipline and competition).
- **Natural key for re-import**: the sheet has no dates or ids, so the stable key is `(scope, season, sheet row position within the season, partner name)`, stored as `external_id = "excel:<scope>:<season>:<seq>:<n-th row with that seq>"`. Inserting a row in the middle of the sheet will shift positions: the preview must show such rows as updates with a diff and let the owner decide, never silently overwrite.
- Importing the unchanged sheet twice yields zero changes. Importing the sheet after adding rows at the end yields only the new rows.
- Verification: after import, recomputed match count, card totals and per-source averages must equal the sheet's `Totaal` values, except where the sheet's own formula is wrong (see layout doc); the test documents each known exception.

## Feedback PDF import (primary going forward)

1. Upload one or many PDFs (drag and drop, or share to the PWA from a phone). Each file is hashed; a file with a known hash is skipped (idempotent) and the original is stored as an `attachment`.
2. Parse the text layer (see `FORMS.md`): header fields, the people line, and the selected option per item (the bold option). Compute item scores and the 10-scale grade; reject and report PDFs that are not one of the known forms.
3. Identify the match: `(start datetime, home team, away team)`. Create it if unknown, otherwise attach the form to the existing match and flag mismatching header facts.
4. Preview with per-file status, then write: one `match_grade` per form with item scores, free text, submitted_at, author and attachment; derive discipline `indoor` when the venue is a hall.
5. **Linking to the Excel rows**: for matches that already exist from the Excel import (which has no dates), propose a match by season, partner name and grades (e.g. the self grade, coach grade and the card counts) and require confirmation. A PDF's grades must equal the sheet's grade or the preview shows the difference.
6. Names of other people (partner, coach, team staff) become `person` records via the same alias review screen.
Tests use anonymised PDFs generated in code or checked-in synthetic PDFs, never the owner's real files.

## RefAssist import

RefAssist is believed to have no API. Options, in order of preference:

1. **Export from RefAssist** if it offers any (Excel, CSV, PDF, iCal feed). Check its menus first: a calendar/iCal feed or an Excel export is by far the most robust. Write a parser per format.
2. **Copy-paste import**: select the appointments table in the browser, paste into a textarea in the app; parse the tab-separated text. Low tech, resilient to layout changes, no credentials involved.
3. **Browser-assisted extraction** (last resort): a small script or browser extension that runs in the owner's own logged-in browser session and reads the pages they can already see, producing the same JSON as the parsers above. Constraints: runs only on demand, only for the owner's own data, no storing of RefAssist credentials anywhere, and the owner checks RefAssist's terms of use first. Do not build server-side scraping that logs in with the owner's password.

RefAssist is where **dates, teams, venues and competitions** for the existing national Excel rows come from. Merging them into the 91 existing matches is the hard part, because the Excel has no date: propose matches by season, partner name and card counts, show candidates with confidence in the preview, and require the owner's confirmation per row. Unmatched RefAssist matches become new matches without grades.

Whichever route is chosen, the output feeds the shared pipeline above with `source = 'refassist'` and, where RefAssist exposes one, its match number as `external_id`.

Needed from the owner before building this: which RefAssist screens list the national matches, what an export looks like (one sample file or a pasted sample with names anonymised), and whether past seasons are available there.
