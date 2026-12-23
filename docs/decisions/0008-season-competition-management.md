# 0008. Season and competition management

Status: accepted

## Context

Seasons and competitions were only created on the side, by the importers and the match form. The national competitions exist only in RefAssist, so the owner has to be able to enter them, and imports and typing leave duplicate teams and venues behind. Data is never deleted (rule 1) and migrations are additive.

## Decision

**Schema** (migration `0005_season_competition_management`, `ADD COLUMN`, `CREATE TABLE` and `CREATE INDEX` only): `competition.level`, `class_group`, `archived_at`; `team.merged_into_id`, `venue.merged_into_id`; table `venue_alias`. The new columns have no CHECK or foreign key, because adding one in SQLite rebuilds the table. The values are validated in code.

**Competitions** stay one row per season. By hand they are national, district or other. A second local name in a season is refused, and a competition that a match or tournament grade refers to stays in its season. A tournament keeps its name, season and scope, because the Excel import finds it by name. Archiving only removes it from the suggestions of the match form. The newest season that has a name decides whether that name is suggested, so an older row does not bring an archived competition back.

**Rollover** copies the live, not archived, local competitions of one season into another and skips names the target already has, so running it twice adds nothing.

**Lookup.** National, district and other are one pool per season when a competition is found by name (`findOrCreateCompetition`), so a hand-made district competition is not duplicated as a national one by an import or the form.

**Merge** of a duplicate team or venue is one transaction: every match that refers to the source, deleted ones included, gets one new revision; the source's name and aliases are added to the target unless it already answers to them; empty fields of the target are filled; the source gets `deleted_at` and `merged_into_id`; one audit row (`team.merge`, `venue.merge`) records the source and the number of matches. It is refused when a match would get the same home and away team, or when the number of matches is no longer the one the owner confirmed. Restoring an older revision follows `merged_into_id`, and is refused when that would make home and away the same.

## Consequences

- A merge has no automatic undo. A wrong one is corrected by hand from the revisions, with a backup as last resort.
- The merge revisions block the undo of earlier import runs of those matches. Aliases copied to the target are not withdrawn by such an undo.
- A bookmark filtered on a merged-away team or venue shows no matches.
- Renaming a competition leaves `class_label` of its matches as it is; a later PDF import with the old class name creates a competition of that name again.
- Outdoor and indoor competitions of the same name in one season cannot both be created by hand.
- Edits of seasons and competitions are audited, but the old values are not kept.
- The statistics scope "national" no longer includes district and other competitions.

## Not verified

Nothing was run against the owner's real data, a real phone or a screen reader.
