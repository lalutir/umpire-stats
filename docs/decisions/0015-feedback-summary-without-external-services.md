# 0015. Typed feedback and a feedback summary without external services

Status: accepted

## Context

The owner wants to record feedback that has no grade, work on points from it, and see a summary of what the feedback says. Feedback holds other people's names and comments.

## Decision

- **No external AI or network service.** Nothing about feedback, matches or people leaves the server for processing. The names and comments of others were given to the owner, not to a third party, and the app keeps working without accounts, keys or costs.
- **Deterministic rules only.** The summary counts and averages grades and item scores, and quotes notes and typed entries as written. There is no sentiment analysis, keyword classification or generated advice. Form notes have no top or tip type, so they are quoted whole.
- **Thresholds** are named constants in `src/lib/server/stats/summary.ts`: fewer than 3 matches behind a number is "too little data", strongest and weakest need 2 eligible items, 5 quotes per list (an identical form remark from the same source and author counts as one). `docs/STATISTICS.md` has the rules.
- **Typed feedback** is its own table with its own append-only history (`feedback_entry`, `feedback_entry_revision`). It has no grade and changes no statistic. A development point is a status on a tip, not a separate record.
- History can be read; an older version of an entry cannot be restored. Delete and undelete work.

## Consequences

- The summary only says what the numbers say; reading the quotes stays with the owner.
- The start page shows the text of open development points and is one of the pages stored for offline reading (ADR 0010). Like the other stored pages it is removed at logout.
- `/feedback` itself is not stored, and entries cannot be typed without a connection.
- The full export and `restore:verify` walk every table, so both new tables are included.
