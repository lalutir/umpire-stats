CREATE TABLE `feedback_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`entry_date` text NOT NULL,
	`from_kind` text NOT NULL,
	`from_name` text,
	`type` text NOT NULL,
	`item` text,
	`match_id` text,
	`text` text NOT NULL,
	`point_status` text,
	FOREIGN KEY (`match_id`) REFERENCES `match`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "feedback_entry_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "feedback_entry_date_valid" CHECK((typeof("entry_date") = 'text' AND "entry_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("entry_date") IS "entry_date")),
	CONSTRAINT "feedback_entry_from_valid" CHECK(("from_kind" IN ('self', 'coach', 'colleague', 'team', 'other'))),
	CONSTRAINT "feedback_entry_type_valid" CHECK(("type" IN ('top', 'tip', 'remark'))),
	CONSTRAINT "feedback_entry_item_valid" CHECK(("item" IS NULL OR "item" IN ('wedstrijdmanagement', 'toepassing_spelregels', 'persoonlijkheid', 'samenwerken', 'positionering'))),
	CONSTRAINT "feedback_entry_text_not_blank" CHECK((typeof("text") = 'text' AND length(trim("text", char(9, 10, 13, 32))) > 0)),
	CONSTRAINT "feedback_entry_status_valid" CHECK(("point_status" IS NULL OR "point_status" IN ('open', 'in_progress', 'done'))),
	CONSTRAINT "feedback_entry_status_only_tip" CHECK(("point_status" IS NULL OR "type" = 'tip'))
);
--> statement-breakpoint
CREATE INDEX `feedback_entry_entry_date_idx` ON `feedback_entry` (`entry_date`);--> statement-breakpoint
CREATE INDEX `feedback_entry_match_id_idx` ON `feedback_entry` (`match_id`);--> statement-breakpoint
CREATE TABLE `feedback_entry_revision` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`entry_id` text NOT NULL,
	`revision_no` integer NOT NULL,
	`snapshot_json` text NOT NULL,
	`changed_by` text,
	`reason` text NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `feedback_entry`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "feedback_entry_revision_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "feedback_entry_revision_no_valid" CHECK((typeof("revision_no") = 'integer' AND "revision_no" >= 1)),
	CONSTRAINT "feedback_entry_revision_snapshot_valid" CHECK((CASE WHEN json_valid("snapshot_json") THEN json_type("snapshot_json") = 'object' ELSE 0 END)),
	CONSTRAINT "feedback_entry_revision_reason_valid" CHECK(("reason" IN ('create', 'edit', 'delete', 'restore', 'import')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feedback_entry_revision_entry_revision_no_unique` ON `feedback_entry_revision` (`entry_id`,`revision_no`);