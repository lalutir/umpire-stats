# 0006. Import pipeline and the feedback PDF importer

Status: accepted

## Context

`docs/IMPORT.md` describes one pipeline for three sources (Excel, RefAssist, RefAssist feedback PDFs): parse, normalise, match, preview, confirm, write, undo, with every raw row kept forever. The feedback PDFs (`docs/FORMS.md`) are the first source to be built, so this step also builds the part every source shares: `import_run`, `import_row`, the run life cycle, the alias review and undo.

## Decision

**Tables** (migration `0003_import_pipeline`, additive; `0004_import_raw_rows_kept` adds triggers). `import_run` (source, status, counters, the decisions the owner made) and `import_row` (one per file or sheet row: `raw_json`, status, `match_id`, error, `result_json`), and `person_alias` (another spelling of a person, like `team_alias`). Triggers reject DELETE and replacing INSERT on both import tables and any change to `import_row.run_id`, `sheet`, `row_no`, `source_key` and `raw_json`: what was read from a file stays as it was read. Statuses are in `src/lib/enums.ts`. Runs: `previewed`, then `applied` or `discarded`, and an applied run can be `undone`.

**Preview is the real write, rolled back.** `executeImport` (`src/lib/server/import/execute.ts`) does the whole import inside the transaction it is given. The preview calls it and rolls the transaction back; confirming calls it again in one immediate transaction and commits. What the owner sees is therefore exactly what confirming does, constraint errors included, and there is no second code path to keep in step. The preview page is recomputed on every visit from the choices in its URL. Cost: the preview takes the write lock for a moment; acceptable for one user.

**One match is a savepoint.** The repository writes (`createMatch`, `setGrade`, ...) accept a connection or a transaction and nest as savepoints. If anything fails while writing one match, none of that match is written and its files are reported as `failed` (`write_failed`); other matches in the run go on. An unreadable or unknown PDF is **never half-imported**: it never reaches this stage, it becomes a failed row with a code, and no attachment, match or person is created for it.

**Reading PDFs.** `pdfjs-dist` 6.5.438 (exact pin, legacy build, loaded lazily) gives text items with position and font; the font name and flags give bold (`src/lib/server/import/pdf/extract.ts`). `layout.ts` builds runs and lines, `parse.ts` assigns header values to the label above or to the left, reads the people block and the selected option per item (the bold one), `forms.ts` holds the option texts of the three templates (a test pins them to the tables in `docs/FORMS.md`) and the grade arithmetic, `normalise.ts` turns text into instants (Europe/Amsterdam to UTC), the season, the class without poule, the venue, and the discipline. A file is accepted only if the item set matches the form kind, every item has exactly one selected option and all items come from one template. Limits: 6 pages, 2 MB a file, 300 files and 64 MB a request (`limits.ts`); the Docker image and compose file set `BODY_SIZE_LIMIT=80M` because adapter-node refuses more than 512 kB by default (a test keeps the two above the limit).

**Originals.** Each readable PDF is written at upload time to `ATTACHMENTS_DIR` (default: `attachments/` next to the database, `/data/attachments` in Docker) under `pdf/ab/cd/<sha256>.pdf`; only hex digits reach the path. The `attachment` row is created when the run is confirmed. A discarded preview leaves its files behind (they are hash-addressed, so a later upload reuses them). They are not in the database snapshots; the off-site copy takes the folder too (ADR 0011).

**Matching.** The natural key of a match is `(kick-off instant, home team, away team)` with names compared without case, accents and spacing; `external_id` is `pdf:` plus the first 32 hex digits of the SHA-256 of that key, with `source = 'refassist_pdf'`. Forms of one match are grouped by that key. An existing match (any source) with the same key gets the forms added and only its empty fields filled. A match that an undone run soft-deleted is restored, not created again (`match(source, external_id)` is unique even for deleted rows). Cards are never written: they stay NULL (unknown), and the worklist `/matches/cards-missing` lists played matches with any NULL count; saving needs all three numbers or the explicit "Geen kaarten".

**Excel link.** A group that matches nothing is compared with live matches of the same season that have no kick-off (the Excel rows). A candidate is offered when its partner matches the form's partner (3 points) or a grade from the same source agrees to 0.05 (2 points each); the preview lists them with a per-source comparison and the owner's cards. Nothing is ever linked without the owner choosing it; the default is a new match. A linked match gets the date, teams and so on in its empty fields; a grade it already has from the same source is enriched with the form (items, note, author, attachment) when the scores agree, and when they differ the preview shows both and keeps the existing grade unless the owner chooses to replace it.

**People and teams.** A printed name resolves through `person.normalized_name` or `person_alias` (teams: name or `team_alias`). If it is unknown, the preview offers existing records that look alike (similarity of at least 0.75, at most four) and defaults to a new record, with one exception: a full name that fits exactly one person known only as 'x. surname' (a RefAssist colleague) is pre-selected as that person (ADR 0007). Choosing a candidate stores the printed spelling as an alias, so the next import resolves it silently. The owner is the person every form is "about" (`GAAT OVER`) and is never created as a person; the partner is the other umpire in the people block (or the partner form's author), the coach comes from the people block or the coach form. Grade `author_name` uses the known spelling of the person.

**Undo.** `result_json` of each row is a journal of what the run did. Undo walks it backwards: soft deletes created or restored matches, grades and attachments, puts replaced grades and filled fields back, withdraws aliases. Teams, people, venues, competitions and seasons stay. Undo is all or nothing, and refuses (`UndoBlockedError`) when any match of the run has a newer revision than the run left, so it can never hide a card count the owner typed since.

**Audit.** `import.applied`, `import.discarded` and `import.undone` go to `audit_log` with the run id and a count, in the same transaction.

**Routes.** `/import` (upload), `/import/[runId]` (preview, confirm, discard, undo, result), `/matches/cards-missing`. All are behind the default-deny guard; none is public.

## Not verified

The parser was written from `docs/FORMS.md` and tested on PDFs generated in code that follow that description. It was not run on real PDFs (the repository rules keep them out of reach of automation), and the first real partner form failed: the labels of the first row are bold, and so is an item title above each item. Both are handled now, and the test PDFs print them; other form variants are still unchecked against real files. `npm run pdf:check -- <folder>` reads a folder with the same reader and prints a table without names, so the owner can compare it with the sheet and with `import/private/forms-extract.md`. Real files may lay out text differently from the synthetic ones; any file that reads wrongly shows up as a failed row or as a wrong grade in the preview, never as a silent write, because the owner confirms every run.

## Consequences

- The Excel importer (ADR 0007) is the second source on this pipeline: it passes a run source to the shared run functions (default `refassist_pdf`, so nothing changes for the PDFs) and keeps its own parse, execute and life-cycle modules under `src/lib/server/import/excel/`.
- Every later source (Excel, RefAssist) reuses `import_run`, `import_row`, the run life cycle, the alias review and undo; only parse, normalise and the grouping differ.
- The first upload of a repeated file still creates an `import_run` and `import_row`: the upload is on record, the data is unchanged.
- A person created from a name the owner later corrects stays as a record; merging is a later tool.
- Shoot-out results (`n-n (n-n)`) store the first pair only and carry a warning.
