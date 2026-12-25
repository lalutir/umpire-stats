-- Custom SQL migration file, put your code below! --
-- Copies the notes that live on grades into the note tables. Insert only: match_grade,
-- tournament_grade and every revision stay as they are (docs/decisions/0014-feedback-notes.md).
INSERT INTO `match_note` (`id`, `match_id`, `source`, `body`, `author_name`, `authored_at`, `edited_at`, `created_at`, `updated_at`)
SELECT `id`, `match_id`, `source`, `note`, `author_name`, `submitted_at`, NULL, `created_at`, `updated_at`
FROM `match_grade`
WHERE `deleted_at` IS NULL AND trim(coalesce(`note`, ''), char(9, 10, 13, 32)) <> '';
--> statement-breakpoint
INSERT INTO `tournament_note` (`id`, `competition_id`, `season_id`, `body`, `created_at`, `updated_at`)
SELECT `id`, `competition_id`, `season_id`, `note`, `created_at`, `updated_at`
FROM `tournament_grade`
WHERE `deleted_at` IS NULL AND `source` = 'tournament_committee' AND trim(coalesce(`note`, ''), char(9, 10, 13, 32)) <> '';
