CREATE TABLE `company_suspension` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`reason` text NOT NULL,
	`reason_sent` integer NOT NULL,
	`suspended_at` integer NOT NULL,
	`suspended_by` text NOT NULL,
	`lifted_at` integer,
	`lifted_by` text,
	`lift_note` text,
	FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `company_suspension_company_idx` ON `company_suspension` (`company_id`,`suspended_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `company_suspension_one_open` ON `company_suspension` (`company_id`) WHERE "company_suspension"."lifted_at" is null;--> statement-breakpoint
CREATE TABLE `subscription_extension` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`subscription_id` text NOT NULL,
	`previous_end` integer NOT NULL,
	`new_end` integer NOT NULL,
	`days` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscription`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `subscription_extension_company_idx` ON `subscription_extension` (`company_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_extension_previous_unique` ON `subscription_extension` (`subscription_id`,`previous_end`);--> statement-breakpoint
ALTER TABLE `user` ADD `status_reason` text;--> statement-breakpoint
ALTER TABLE `user` ADD `status_changed_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `status_changed_by` text;--> statement-breakpoint
ALTER TABLE `user` ADD `archived_email` text;--> statement-breakpoint
CREATE INDEX `audit_log_company_actor_idx` ON `audit_log` (`company_id`,`actor_user_id`,`occurred_at`);