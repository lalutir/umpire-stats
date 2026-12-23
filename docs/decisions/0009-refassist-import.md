# ADR 0009: RefAssist saved-page import, rounds and the cup split

Status: accepted

## Context

National appointments exist only in RefAssist, which has no API. The owner saves the appointments
page (.htm) and uploads it (docs/IMPORT.md, "RefAssist import"). The import runs on the shared
pipeline of ADR 0006.

## Decisions

- **Parser.** `htmlparser2` reads only `div.card-assignment`: `data-matchid`, `.ca-teams`,
  `.ca-meta`, `.ca-footer-role` and the labelled fields. No other attribute is read. The uploaded
  file is not stored (it holds a token and account ids): no file, no attachment, no hash. A raw row
  holds the extracted fields only, and card content is never logged.
- **Matching.** In order: `(source 'refassist', match id)`; the ledger (the match any applied
  RefAssist row named for this id, also unchanged and held rows; the latest wins; an undone run and
  what later runs inherited from it do not count); the only live
  match with the same date, home and away team (an equal kick-off first, more than one needs a
  choice); an Excel match of the same season and partner, only when chosen; otherwise a new match.
  Reserve and unknown roles and cards with an unrecognised marker are not imported unless the owner
  includes them. Beside Excel candidates only, "new match" is a default, not a choice: a team choice
  that reveals the card's own match wins over it.
- **Writing.** Empty fields are filled. A different date or kick-off, venue, round, team, partner,
  discipline or role, a past `scheduled` match and a future `cancelled` one are listed and written
  only on request. A field the
  owner cleared is filled again, and a difference shows again on every upload.
- **Deleted matches.** Only a match this import created and an undo hid comes back. A match the
  owner deleted stays deleted.
- **Cancellation.** Scheduled RefAssist matches of a season on the page that are not on it are
  listed. None is cancelled without a tick, because a partial page looks the same. The journal of a
  cancellation is kept on the first row of the run, as the match has no card there.
- **Competition and round.** `match.round` is new (nullable, migration 0006). A cup name is split
  into competition and round. A championship (`NK`) is split only with the name of a tournament card
  on those dates. **Deviation from the table in docs/IMPORT.md:** a league keeps the whole text
  ('Heren - 2e klasse'), the name the PDF import already uses, so existing competitions are reused.
  A correction of a split in the preview is not remembered for a later upload.
- **PDF import.** Uses the same split, completes a RefAssist match (status `played`), and finds it
  by date and teams when the kick-off moved.
- **Older PDF cup matches.** Moved only by the owner on `/competitions/split`, with a preview. Each
  moved match gets a revision, which blocks an undo of its earlier import. The old competition is
  archived. No migration moves data.
- **Names.** 'x. surname' is offered as the same person as a full name; the default stays a new
  person and an alias is added only when chosen.

## Consequences

- A change of the RefAssist page structure shows as failed or flagged cards, or as a refused upload.
- Excel rows imported after RefAssist matches are not linked to them.

## Not verified

The parser was written from the description in docs/IMPORT.md: no real saved page was read. The
class names, labels, date formats and role texts must be checked with a first preview of a real
page. The cup split was not run on real data.
