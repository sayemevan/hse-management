CREATE TABLE `company_notification_default` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`category` text NOT NULL,
	`in_app` integer,
	`email` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `company_notification_default_unique` ON `company_notification_default` (`company_id`,`category`);--> statement-breakpoint
CREATE TABLE `notification_preference` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`category` text NOT NULL,
	`in_app` integer,
	`email` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_preference_unique` ON `notification_preference` (`user_id`,`category`);--> statement-breakpoint
ALTER TABLE `document` ADD `expires_on` text;--> statement-breakpoint
CREATE INDEX `document_expires_idx` ON `document` (`expires_on`);--> statement-breakpoint
ALTER TABLE `notification` ADD `email_state` text DEFAULT 'skipped' NOT NULL;--> statement-breakpoint
CREATE INDEX `notification_email_idx` ON `notification` (`email_state`,`created_at`);--> statement-breakpoint
CREATE INDEX `email_outbox_recipient_idx` ON `email_outbox` (`recipient`,`created_at`);