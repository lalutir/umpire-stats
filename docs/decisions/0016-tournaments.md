# 0016. Tournaments and tournament days

Status: accepted (2026-12-25)

## Context

Matches played at a tournament were only recognisable by competition text, date and venue. The owner wants a tournament with days and notes, a page per tournament, and proposals from the feedback PDFs and RefAssist pages. Data is kept forever and imports are idempotent.

## Decision

- Three tables (`tournament`, `tournament_day`, `tournament_day_note`) and two columns on `match` (`tournament_id`, `tournament_day_id`), all additive (migration `0011_tournaments`). The match columns are added with `ALTER TABLE ... ADD ... REFERENCES`, so `match` is not rebuilt; `db/tournament-link.ts` checks what a foreign key cannot (deleted rows, day, date and season).
- A match belongs to at most one tournament, with a day only when it has a date. A day must be a day of that tournament on the match date. When the date changes the day follows, or is cleared. The repository never creates a day by itself.
- A link change is an ordinary match change: one `match_revision`, visible in the history, restorable.
- A tournament may point to one international competition and season. The tournament grade and note are read through it, never copied. `tournament_grade`, `tournament_note` and `match.round` are not written.
- `server/tournaments/suggest.ts` is pure. Strong signals (RefAssist tournament card, poulefase, halve or kwart finale, finale or NK in a class that is no cup, Bondgedelegeerde or Locatieleiding, international competition) are pre-selected in a preview; the same date and venue alone is offered unselected. Proposals reuse an existing tournament first.
- Nothing is linked without a posted decision: an upload that applies at once links nothing.
- Undo of an import run takes its links back and soft-deletes the tournaments and days it created that nothing else uses and that were not changed since.
- Matches imported earlier get proposals on `/tournaments/suggestions`, built from the stored `import_row` data. It is not an import run: a link is taken back per match through its revisions. A match changed since the preview is refused.

## Consequences

- Linking adds a revision, so an earlier import of that match can no longer be undone.
- A proposed group cannot be split in one step; each match is chosen separately.
- The Excel preview proposes nothing (the sheet has no dates); its international matches are on the backfill page.
- The match form posts the tournament only; the day follows the match date. A day created that way is not audited on its own, the match revision records it.
- Tournament pages are not stored for offline reading.
