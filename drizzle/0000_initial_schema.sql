CREATE TABLE `attachment` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`sha256` text NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`stored_path` text NOT NULL,
	`source` text NOT NULL,
	CONSTRAINT "attachment_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "attachment_sha256_format" CHECK((typeof("sha256") = 'text' AND length("sha256") = 64 AND "sha256" NOT GLOB '*[^0-9a-f]*')),
	CONSTRAINT "attachment_size_valid" CHECK((typeof("size_bytes") = 'integer' AND "size_bytes" >= 0)),
	CONSTRAINT "attachment_source_valid" CHECK(("source" IN ('refassist_pdf', 'excel', 'manual', 'other')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attachment_sha256_live` ON `attachment` (`sha256`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`user_id` text,
	`action` text NOT NULL,
	`entity` text,
	`entity_id` text,
	`detail_json` text,
	`ip_hash` text,
	CONSTRAINT "audit_log_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "audit_log_detail_json_valid" CHECK(("detail_json" IS NULL OR CASE WHEN json_valid("detail_json") THEN json_type("detail_json") IN ('array', 'object') ELSE 0 END))
);
--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_log_created_at_idx` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `competition` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`scope` text NOT NULL,
	`discipline` text,
	`season_id` text,
	`external_ref` text,
	`notes` text,
	FOREIGN KEY (`season_id`) REFERENCES `season`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "competition_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "competition_scope_valid" CHECK(("scope" IN ('national', 'international', 'district', 'other'))),
	CONSTRAINT "competition_discipline_valid" CHECK(("discipline" IS NULL OR "discipline" IN ('outdoor', 'indoor')))
);
--> statement-breakpoint
CREATE INDEX `competition_season_id_idx` ON `competition` (`season_id`);--> statement-breakpoint
CREATE TABLE `match` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`season_id` text NOT NULL,
	`scope` text NOT NULL,
	`seq_in_season` integer,
	`discipline` text,
	`match_date` text,
	`kickoff_at` text,
	`competition_id` text,
	`category` text,
	`home_team_id` text,
	`away_team_id` text,
	`home_country` text,
	`away_country` text,
	`venue_id` text,
	`hall_or_pitch` text,
	`class_label` text,
	`poule` text,
	`partner_id` text,
	`role` text DEFAULT 'umpire' NOT NULL,
	`cards_green` integer,
	`cards_yellow` integer,
	`cards_red` integer,
	`home_score` integer,
	`away_score` integer,
	`fee_cents` integer,
	`travel_km` real,
	`travel_cost_cents` integer,
	`status` text DEFAULT 'played' NOT NULL,
	`notes` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`external_id` text,
	`legacy_overall_grade` real,
	FOREIGN KEY (`season_id`) REFERENCES `season`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`competition_id`) REFERENCES `competition`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`home_team_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`away_team_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`venue_id`) REFERENCES `venue`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`partner_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "match_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "match_scope_valid" CHECK(("scope" IN ('national', 'international'))),
	CONSTRAINT "match_discipline_valid" CHECK(("discipline" IS NULL OR "discipline" IN ('outdoor', 'indoor'))),
	CONSTRAINT "match_role_valid" CHECK(("role" IN ('umpire', 'reserve', 'video', 'other'))),
	CONSTRAINT "match_status_valid" CHECK(("status" IN ('played', 'scheduled', 'cancelled'))),
	CONSTRAINT "match_source_valid" CHECK(("source" IN ('excel', 'refassist', 'refassist_pdf', 'manual'))),
	CONSTRAINT "match_date_valid" CHECK(("match_date" IS NULL OR (typeof("match_date") = 'text' AND "match_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("match_date") IS "match_date"))),
	CONSTRAINT "match_kickoff_valid" CHECK(("kickoff_at" IS NULL OR (typeof("kickoff_at") = 'text' AND "kickoff_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("kickoff_at") IS NOT NULL))),
	CONSTRAINT "match_seq_valid" CHECK(("seq_in_season" IS NULL OR (typeof("seq_in_season") = 'integer' AND "seq_in_season" >= 1))),
	CONSTRAINT "match_cards_valid" CHECK(("cards_green" IS NULL OR (typeof("cards_green") = 'integer' AND "cards_green" >= 0)) AND ("cards_yellow" IS NULL OR (typeof("cards_yellow") = 'integer' AND "cards_yellow" >= 0)) AND ("cards_red" IS NULL OR (typeof("cards_red") = 'integer' AND "cards_red" >= 0))),
	CONSTRAINT "match_scores_valid" CHECK(("home_score" IS NULL OR (typeof("home_score") = 'integer' AND "home_score" >= 0)) AND ("away_score" IS NULL OR (typeof("away_score") = 'integer' AND "away_score" >= 0))),
	CONSTRAINT "match_money_travel_valid" CHECK(("fee_cents" IS NULL OR (typeof("fee_cents") = 'integer' AND "fee_cents" >= 0)) AND ("travel_cost_cents" IS NULL OR (typeof("travel_cost_cents") = 'integer' AND "travel_cost_cents" >= 0)) AND ("travel_km" IS NULL OR (typeof("travel_km") IN ('real', 'integer') AND "travel_km" >= 0))),
	CONSTRAINT "match_legacy_grade_valid" CHECK(("legacy_overall_grade" IS NULL OR (typeof("legacy_overall_grade") IN ('real', 'integer') AND "legacy_overall_grade" >= 1 AND "legacy_overall_grade" <= 10)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `match_source_external_id_unique` ON `match` (`source`,`external_id`) WHERE "external_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `match_season_id_idx` ON `match` (`season_id`);--> statement-breakpoint
CREATE INDEX `match_match_date_idx` ON `match` (`match_date`);--> statement-breakpoint
CREATE INDEX `match_competition_id_idx` ON `match` (`competition_id`);--> statement-breakpoint
CREATE INDEX `match_partner_id_idx` ON `match` (`partner_id`);--> statement-breakpoint
CREATE TABLE `match_grade` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`match_id` text NOT NULL,
	`source` text NOT NULL,
	`score_10` real NOT NULL,
	`form_version` text,
	`item_scores_json` text,
	`raw_total` real,
	`raw_max` real,
	`note` text,
	`submitted_at` text,
	`author_name` text,
	`attachment_id` text,
	FOREIGN KEY (`match_id`) REFERENCES `match`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`attachment_id`) REFERENCES `attachment`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "match_grade_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "match_grade_source_valid" CHECK(("source" IN ('self', 'partner', 'coach', 'home_team', 'away_team', 'other'))),
	CONSTRAINT "match_grade_score_10_range" CHECK((typeof("score_10") IN ('real', 'integer') AND "score_10" >= 1 AND "score_10" <= 10)),
	CONSTRAINT "match_grade_form_version_valid" CHECK(("form_version" IS NULL OR "form_version" IN ('v1_1to3', 'v2_1to5'))),
	CONSTRAINT "match_grade_item_scores_json_valid" CHECK(("item_scores_json" IS NULL OR CASE WHEN json_valid("item_scores_json") THEN json_type("item_scores_json") IN ('array', 'object') ELSE 0 END)),
	CONSTRAINT "match_grade_raw_valid" CHECK((("raw_total" IS NULL AND "raw_max" IS NULL) OR (typeof("raw_total") IN ('real', 'integer') AND typeof("raw_max") IN ('real', 'integer') AND "raw_max" > 0 AND "raw_total" >= 0 AND "raw_total" <= "raw_max"))),
	CONSTRAINT "match_grade_submitted_at_valid" CHECK(("submitted_at" IS NULL OR (typeof("submitted_at") = 'text' AND "submitted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("submitted_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `match_grade_match_source_live` ON `match_grade` (`match_id`,`source`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `match_grade_match_id_idx` ON `match_grade` (`match_id`);--> statement-breakpoint
CREATE TABLE `match_revision` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`match_id` text NOT NULL,
	`revision_no` integer NOT NULL,
	`snapshot_json` text NOT NULL,
	`changed_by` text,
	`reason` text NOT NULL,
	FOREIGN KEY (`match_id`) REFERENCES `match`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "match_revision_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "match_revision_no_valid" CHECK((typeof("revision_no") = 'integer' AND "revision_no" >= 1)),
	CONSTRAINT "match_revision_snapshot_valid" CHECK((CASE WHEN json_valid("snapshot_json") THEN json_type("snapshot_json") = 'object' ELSE 0 END)),
	CONSTRAINT "match_revision_reason_valid" CHECK(("reason" IN ('create', 'edit', 'delete', 'restore', 'import')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `match_revision_match_revision_no_unique` ON `match_revision` (`match_id`,`revision_no`);--> statement-breakpoint
CREATE TABLE `person` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`display_name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`notes` text,
	CONSTRAINT "person_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE INDEX `person_normalized_name_idx` ON `person` (`normalized_name`);--> statement-breakpoint
CREATE TABLE `season` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`label` text NOT NULL,
	`start_date` text,
	`end_date` text,
	CONSTRAINT "season_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "season_label_format" CHECK(("label" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]')),
	CONSTRAINT "season_dates_valid" CHECK(("start_date" IS NULL OR (typeof("start_date") = 'text' AND "start_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("start_date") IS "start_date")) AND ("end_date" IS NULL OR (typeof("end_date") = 'text' AND "end_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("end_date") IS "end_date"))),
	CONSTRAINT "season_dates_ordered" CHECK(("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `season_label_unique` ON `season` (`label`);--> statement-breakpoint
CREATE TABLE `team` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`club_name` text,
	`team_code` text,
	`country` text,
	`external_ref` text,
	CONSTRAINT "team_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE INDEX `team_name_idx` ON `team` (`name`);--> statement-breakpoint
CREATE TABLE `team_alias` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`team_id` text NOT NULL,
	`alias` text NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "team_alias_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_alias_team_alias_live` ON `team_alias` (`team_id`,`alias`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `tournament_grade` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`competition_id` text NOT NULL,
	`season_id` text NOT NULL,
	`source` text DEFAULT 'tournament_committee' NOT NULL,
	`score_10` real NOT NULL,
	`note` text,
	FOREIGN KEY (`competition_id`) REFERENCES `competition`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`season_id`) REFERENCES `season`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tournament_grade_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "tournament_grade_source_valid" CHECK(("source" IN ('tournament_committee', 'other'))),
	CONSTRAINT "tournament_grade_score_10_range" CHECK((typeof("score_10") IN ('real', 'integer') AND "score_10" >= 1 AND "score_10" <= 10))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_grade_competition_season_source_live` ON `tournament_grade` (`competition_id`,`season_id`,`source`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `tournament_grade_season_id_idx` ON `tournament_grade` (`season_id`);--> statement-breakpoint
CREATE TABLE `venue` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`city` text,
	`country` text,
	`distance_km_from_home` real,
	`external_ref` text,
	CONSTRAINT "venue_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "venue_distance_valid" CHECK(("distance_km_from_home" IS NULL OR (typeof("distance_km_from_home") IN ('real', 'integer') AND "distance_km_from_home" >= 0)))
);
