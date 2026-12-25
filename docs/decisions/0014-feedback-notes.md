# 0014. Feedback notes per grade source, stored apart from the grades

Status: accepted

## Context

The owner writes free-text feedback per grade source (self, partner, umpire coach, home team, away team), often without a grade, and corrects text imported from feedback PDFs. Until now the only note was a column on `match_grade`, which needs a grade.

## Decision

- **Two new tables.** `match_note` (one live row per match and source: `body`, `author_name`, `authored_at`, `edited_at`) and `tournament_note` (one live row per competition and season). A note never creates a grade, and a missing grade stays absent.
- **Existing data is only added to.** Migration `0007` creates the tables and `0008` copies every non-blank note of a live grade row into them. The old `match_grade.note` and `tournament_grade.note` columns keep their content and are no longer read or written for new notes.
- **A match note is cleared by an empty body**, so the clearing is a revision like any edit. A tournament note has no revisions: a change soft-deletes the row and inserts a new one, which keeps the earlier text.
- **`edited_at`** marks text the owner typed. A hand correction keeps the author and date of an imported note.
- **Revisions.** A match snapshot gets `notes[]`; the snapshot version stays 1. Older snapshots have no `notes[]`, and their note is read from `grades[].note`.
- **Restore** puts the notes of the chosen version back and marks the changed ones as hand-edited, so a later import asks before replacing them. From a version with `notes[]`, a note that did not exist then is cleared. From an older version nothing is cleared, so notes of other sources written since remain.
- **PDF import.** A form without a note never blanks one. A note that was not edited by hand follows the form's grade when that is added or replaced. A hand-edited note that differs from the form's text is shown side by side and replaced only when the owner chooses so; the choice is tied to both texts, so a newer edit makes it lapse.
- **Length.** The form accepts 5000 characters; a longer stored note (imported) is accepted unchanged when posted back. Line endings are stored as `\n`.
- **Safety.** Notes are rendered as text, never as HTML, and are not written to logs.

## Consequences

The export and the restore check list the tables of the database, so both cover the new ones. Undoing a PDF import from before this change leaves the note that `0008` copied. Uploading a byte-identical file again asks nothing, since it is reported as already imported. Excel import has no notes.
