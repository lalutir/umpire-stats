# 0017. Import of a tournament performance report

Status: accepted

## Context

International matches come from the owner's sheet, which has no dates. After a tournament the organiser gives an umpire a performance report (a PDF): the matches the umpire was appointed to, with date, time, result and role, one overall mark and written feedback. There are no grades per match.

## Decision

- **A report adds to matches, it never creates them.** The match comes from the sheet with its cards, partner and grade. An assignment is matched on the pair of countries, and on age group and gender when two matches share a pair. When that does not leave exactly one match, the owner picks it or leaves it out.
- **Only U1 and U2.** Reserve assignments are listed and skipped.
- **Empty fields only.** Date, start time and score are filled when empty. A match that already has another date gets nothing from that assignment. The season of a match is never changed, also when a match falls after the 1 August boundary: the tournament grade is kept per competition and season.
- **A start time only for a tournament in the Netherlands.** The report prints local time and no time zone; other places would need a zone per venue.
- **The report's mark is not imported.** The tournament grade the owner holds is the one that counts and the two can differ. The mark is shown next to the stored grade in the preview and stored nowhere in the data model (it stays in the kept original).
- **The feedback is a note of the umpire coach** on every international match of the same competition and season as a matched assignment, with the "Entered By" name as author. It is not a tournament note, so it shows on each match. A different note already there is kept unless the owner ticks "replace". The feedback summary quotes identical remarks once, with all their matches.
- **The same pipeline as the other imports** (ADR 0006): the preview is the real run rolled back, every row is kept in `import_row`, each changed match gets a `match_revision`, a second upload changes nothing and the run can be undone. `import_run.source` stays `refassist_pdf` (it allows three values, and widening a CHECK means rebuilding the table); the new nullable `import_run.format` is `tournament_report` for these runs and NULL for all others.

## Consequences

- The reader knows one layout: a label and value header, a "Notes" column and a "Match Assignments" table with Competition, Match, Date/Time, Result and Role. Another report layout is refused as not recognised. It is tested on generated PDFs.
- Country codes are matched to the names in the sheet through a table in `report/link.ts`. A country that is not in it is linked by hand in the preview.
