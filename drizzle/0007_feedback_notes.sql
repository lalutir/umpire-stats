CREATE TABLE `match_note` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`match_id` text NOT NULL,
	`source` text NOT NULL,
	`body` text NOT NULL,
	`author_name` text,
	`authored_at` text,
	`edited_at` text,
	FOREIGN KEY (`match_id`) REFERENCES `match`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "match_note_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "match_note_source_valid" CHECK(("source" IN ('self', 'partner', 'coach', 'home_team', 'away_team', 'other'))),
	CONSTRAINT "match_note_authored_at_valid" CHECK(("authored_at" IS NULL OR (typeof("authored_at") = 'text' AND "authored_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("authored_at") IS NOT NULL))),
	CONSTRAINT "match_note_edited_at_valid" CHECK(("edited_at" IS NULL OR (typeof("edited_at") = 'text' AND "edited_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("edited_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `match_note_match_source_live` ON `match_note` (`match_id`,`source`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `match_note_match_id_idx` ON `match_note` (`match_id`);--> statement-breakpoint
CREATE TABLE `tournament_note` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`competition_id` text NOT NULL,
	`season_id` text NOT NULL,
	`body` text NOT NULL,
	FOREIGN KEY (`competition_id`) REFERENCES `competition`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`season_id`) REFERENCES `season`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tournament_note_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "tournament_note_body_present" CHECK((length("body") > 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_note_competition_season_live` ON `tournament_note` (`competition_id`,`season_id`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `tournament_note_season_id_idx` ON `tournament_note` (`season_id`);