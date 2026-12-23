CREATE TABLE `venue_alias` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`venue_id` text NOT NULL,
	`alias` text NOT NULL,
	FOREIGN KEY (`venue_id`) REFERENCES `venue`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "venue_alias_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_alias_venue_alias_live` ON `venue_alias` (`venue_id`,`alias`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE `competition` ADD `level` text;--> statement-breakpoint
ALTER TABLE `competition` ADD `class_group` text;--> statement-breakpoint
ALTER TABLE `competition` ADD `archived_at` text;--> statement-breakpoint
ALTER TABLE `team` ADD `merged_into_id` text;--> statement-breakpoint
ALTER TABLE `venue` ADD `merged_into_id` text;