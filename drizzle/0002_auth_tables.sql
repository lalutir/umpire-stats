CREATE TABLE `recovery_code` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`user_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "recovery_code_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "recovery_code_hash_valid" CHECK((typeof("code_hash") = 'text' AND length("code_hash") = 64 AND "code_hash" NOT GLOB '*[^0-9a-f]*')),
	CONSTRAINT "recovery_code_used_at_valid" CHECK(("used_at" IS NULL OR (typeof("used_at") = 'text' AND "used_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("used_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recovery_code_hash_live` ON `recovery_code` (`code_hash`) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `recovery_code_user_id_idx` ON `recovery_code` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`state` text NOT NULL,
	`absolute_expires_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`device_label` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "session_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "session_token_hash_valid" CHECK((typeof("token_hash") = 'text' AND length("token_hash") = 64 AND "token_hash" NOT GLOB '*[^0-9a-f]*')),
	CONSTRAINT "session_state_valid" CHECK(("state" IN ('pending', 'active'))),
	CONSTRAINT "session_times_valid" CHECK((typeof("absolute_expires_at") = 'text' AND "absolute_expires_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("absolute_expires_at") IS NOT NULL) AND (typeof("last_seen_at") = 'text' AND "last_seen_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("last_seen_at") IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_hash_unique` ON `session` (`token_hash`);--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`deleted_at` text,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`totp_secret_encrypted` text,
	`totp_enabled` integer DEFAULT 0 NOT NULL,
	`totp_last_step` integer,
	`last_login_at` text,
	CONSTRAINT "user_timestamps_iso" CHECK((typeof("created_at") = 'text' AND "created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("created_at") IS NOT NULL) AND (typeof("updated_at") = 'text' AND "updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("updated_at") IS NOT NULL) AND ("deleted_at" IS NULL OR (typeof("deleted_at") = 'text' AND "deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("deleted_at") IS NOT NULL))),
	CONSTRAINT "user_email_valid" CHECK((typeof("email") = 'text' AND "email" = lower(trim("email")) AND length("email") BETWEEN 3 AND 254 AND instr("email", '@') > 1)),
	CONSTRAINT "user_password_hash_argon2id" CHECK((typeof("password_hash") = 'text' AND "password_hash" GLOB '$argon2id$*')),
	CONSTRAINT "user_totp_secret_valid" CHECK(("totp_secret_encrypted" IS NULL OR typeof("totp_secret_encrypted") = 'text')),
	CONSTRAINT "user_totp_enabled_valid" CHECK((typeof("totp_enabled") = 'integer' AND "totp_enabled" IN (0, 1)) AND ("totp_enabled" = 0 OR "totp_secret_encrypted" IS NOT NULL)),
	CONSTRAINT "user_totp_last_step_valid" CHECK(("totp_last_step" IS NULL OR (typeof("totp_last_step") = 'integer' AND "totp_last_step" >= 0))),
	CONSTRAINT "user_last_login_at_valid" CHECK(("last_login_at" IS NULL OR (typeof("last_login_at") = 'text' AND "last_login_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*Z' AND datetime("last_login_at") IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_live` ON `user` (`email`) WHERE "deleted_at" IS NULL;