CREATE TABLE `tournament` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`season_id` text NOT NULL,
	`discipline` text,
	`scope` text NOT NULL,
	`venue_id` text,
	`competition_id` text,
	FOREIGN KEY (`season_id`) REFERENCES `season`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`venue_id`) REFERENCES `venue`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`competition_id`) REFERENCES `competition`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tournament_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "tournament_name_present" CHECK((length("name") > 0)),
	CONSTRAINT "tournament_discipline_valid" CHECK(("discipline" IS NULL OR "discipline" IN ('outdoor', 'indoor'))),
	CONSTRAINT "tournament_scope_valid" CHECK(("scope" IN ('national', 'international', 'district', 'other')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_competition_season_live` ON `tournament` (`competition_id`,`season_id`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `tournament_season_id_idx` ON `tournament` (`season_id`);--> statement-breakpoint
CREATE TABLE `tournament_day` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`tournament_id` text NOT NULL,
	`day_date` text NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournament`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tournament_day_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "tournament_day_date_valid" CHECK((typeof("day_date") = 'text' AND "day_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("day_date") IS "day_date"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_day_date_live` ON `tournament_day` (`tournament_id`,`day_date`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `tournament_day_note` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`tournament_day_id` text NOT NULL,
	`body` text NOT NULL,
	FOREIGN KEY (`tournament_day_id`) REFERENCES `tournament_day`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tournament_day_note_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "tournament_day_note_body_present" CHECK((length("body") > 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_day_note_day_live` ON `tournament_day_note` (`tournament_day_id`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE `match` ADD `tournament_id` text REFERENCES `tournament`(`id`) ON DELETE restrict;--> statement-breakpoint
ALTER TABLE `match` ADD `tournament_day_id` text REFERENCES `tournament_day`(`id`) ON DELETE restrict;--> statement-breakpoint
CREATE INDEX `match_tournament_id_idx` ON `match` (`tournament_id`);--> statement-breakpoint
CREATE INDEX `match_tournament_day_id_idx` ON `match` (`tournament_day_id`);