CREATE TABLE `document` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text,
	`number` integer NOT NULL,
	`own_number` text,
	`own_number_key` text,
	`title` text NOT NULL,
	`description` text,
	`tags` text NOT NULL,
	`category_id` text NOT NULL,
	`folder_id` text,
	`access` text NOT NULL,
	`current_version_id` text NOT NULL,
	`search_key` text NOT NULL,
	`deleted_at` integer,
	`deleted_by` text,
	`delete_reason` text,
	`files_removed_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `document_category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_number_project_unique` ON `document` (`project_id`,`number`) WHERE "document"."project_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `document_number_company_unique` ON `document` (`company_id`,`number`) WHERE "document"."project_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `document_own_number_project_unique` ON `document` (`project_id`,`own_number_key`) WHERE "document"."project_id" is not null and "document"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `document_own_number_company_unique` ON `document` (`company_id`,`own_number_key`) WHERE "document"."project_id" is null and "document"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX `document_library_idx` ON `document` (`company_id`,`project_id`,`folder_id`);--> statement-breakpoint
CREATE INDEX `document_category_idx` ON `document` (`company_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `document_deleted_idx` ON `document` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `document_category` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name_en` text,
	`name_ar` text,
	`name_key_en` text,
	`name_key_ar` text,
	`status` text NOT NULL,
	`position` integer NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_category_name_en_unique` ON `document_category` (`company_id`,`name_key_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `document_category_name_ar_unique` ON `document_category` (`company_id`,`name_key_ar`);--> statement-breakpoint
CREATE UNIQUE INDEX `document_category_seed_unique` ON `document_category` (`company_id`,`seed_key`);--> statement-breakpoint
CREATE TABLE `document_folder` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text,
	`parent_id` text,
	`parent_key` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_folder_name_unique` ON `document_folder` (`company_id`,`parent_key`,`name_key`);--> statement-breakpoint
CREATE TABLE `document_follower` (
	`document_id` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`document_id`, `user_id`),
	FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `document_access` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_access_unique` ON `document_access` (`document_id`,`kind`,`subject`);--> statement-breakpoint
CREATE INDEX `document_access_subject_idx` ON `document_access` (`kind`,`subject`);--> statement-breakpoint
CREATE TABLE `document_version` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`document_id` text NOT NULL,
	`number` integer NOT NULL,
	`file_id` text NOT NULL,
	`file_name` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum` text NOT NULL,
	`note` text,
	`reused_from` integer,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_version_number_unique` ON `document_version` (`document_id`,`number`);--> statement-breakpoint
CREATE INDEX `document_version_checksum_idx` ON `document_version` (`company_id`,`checksum`);--> statement-breakpoint
CREATE TABLE `saved_filter` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`user_id` text NOT NULL,
	`list_key` text NOT NULL,
	`project_id` text,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`params` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `saved_filter_name_unique` ON `saved_filter` (`user_id`,`list_key`,`name_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `saved_filter_default_unique` ON `saved_filter` (`user_id`,`list_key`) WHERE "saved_filter"."is_default" = 1;--> statement-breakpoint
CREATE TABLE `company_counter` (
	`company_id` text NOT NULL,
	`kind` text NOT NULL,
	`next_value` integer NOT NULL,
	PRIMARY KEY(`company_id`, `kind`)
);
--> statement-breakpoint
ALTER TABLE `emergency_drill` ADD `search_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `inspection` ADD `search_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `permit` ADD `search_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `project` ADD `search_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `risk_assessment` ADD `search_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `safety_event` ADD `search_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `toolbox_talk` ADD `search_key` text DEFAULT '' NOT NULL;