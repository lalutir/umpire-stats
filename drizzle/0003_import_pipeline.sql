CREATE TABLE `import_row` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`run_id` text NOT NULL,
	`sheet` text,
	`row_no` integer NOT NULL,
	`source_key` text,
	`raw_json` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`match_id` text,
	`error` text,
	`result_json` text,
	FOREIGN KEY (`run_id`) REFERENCES `import_run`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`match_id`) REFERENCES `match`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "import_row_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "import_row_row_no_valid" CHECK((typeof("row_no") = 'integer' AND "row_no" >= 1)),
	CONSTRAINT "import_row_status_valid" CHECK(("status" IN ('pending', 'duplicate', 'failed', 'created', 'updated', 'skipped', 'undone'))),
	CONSTRAINT "import_row_raw_json_valid" CHECK((CASE WHEN json_valid("raw_json") THEN json_type("raw_json") = 'object' ELSE 0 END)),
	CONSTRAINT "import_row_result_json_valid" CHECK(("result_json" IS NULL OR CASE WHEN json_valid("result_json") THEN json_type("result_json") IN ('array', 'object') ELSE 0 END))
);
--> statement-breakpoint
CREATE INDEX `import_row_run_id_idx` ON `import_row` (`run_id`);--> statement-breakpoint
CREATE INDEX `import_row_source_key_idx` ON `import_row` (`source_key`);--> statement-breakpoint
CREATE INDEX `import_row_match_id_idx` ON `import_row` (`match_id`);--> statement-breakpoint
CREATE TABLE `import_run` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`source` text NOT NULL,
	`status` text DEFAULT 'previewed' NOT NULL,
	`filename` text,
	`file_sha256` text,
	`started_at` text NOT NULL,
	`finished_at` text,
	`rows_total` integer DEFAULT 0 NOT NULL,
	`rows_created` integer DEFAULT 0 NOT NULL,
	`rows_updated` integer DEFAULT 0 NOT NULL,
	`rows_skipped` integer DEFAULT 0 NOT NULL,
	`rows_failed` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`decisions_json` text,
	CONSTRAINT "import_run_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "import_run_source_valid" CHECK(("source" IN ('excel', 'refassist', 'refassist_pdf'))),
	CONSTRAINT "import_run_status_valid" CHECK(("status" IN ('previewed', 'applied', 'discarded', 'undone'))),
	CONSTRAINT "import_run_started_at_valid" CHECK((typeof("started_at") = 'text' AND "started_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("started_at") IS NOT NULL)),
	CONSTRAINT "import_run_finished_at_valid" CHECK(("finished_at" IS NULL OR (typeof("finished_at") = 'text' AND "finished_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("finished_at") IS NOT NULL))),
	CONSTRAINT "import_run_file_sha256_valid" CHECK(("file_sha256" IS NULL OR (typeof("file_sha256") = 'text' AND length("file_sha256") = 64 AND "file_sha256" NOT GLOB '*[^0-9a-f]*'))),
	CONSTRAINT "import_run_counts_valid" CHECK((typeof("rows_total") = 'integer' AND "rows_total" >= 0) AND (typeof("rows_created") = 'integer' AND "rows_created" >= 0) AND (typeof("rows_updated") = 'integer' AND "rows_updated" >= 0) AND (typeof("rows_skipped") = 'integer' AND "rows_skipped" >= 0) AND (typeof("rows_failed") = 'integer' AND "rows_failed" >= 0)),
	CONSTRAINT "import_run_decisions_json_valid" CHECK(("decisions_json" IS NULL OR CASE WHEN json_valid("decisions_json") THEN json_type("decisions_json") = 'object' ELSE 0 END))
);
--> statement-breakpoint
CREATE INDEX `import_run_status_idx` ON `import_run` (`status`);--> statement-breakpoint
CREATE INDEX `import_run_started_at_idx` ON `import_run` (`started_at`);--> statement-breakpoint
CREATE TABLE `person_alias` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`person_id` text NOT NULL,
	`alias` text NOT NULL,
	`normalized_alias` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "person_alias_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_alias_normalized_live` ON `person_alias` (`normalized_alias`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `person_alias_person_id_idx` ON `person_alias` (`person_id`);