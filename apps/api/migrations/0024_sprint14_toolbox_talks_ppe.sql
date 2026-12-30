CREATE TABLE `ppe_category` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name_en` text NOT NULL,
	`name_ar` text NOT NULL,
	`name_key_en` text NOT NULL,
	`name_key_ar` text NOT NULL,
	`status` text NOT NULL,
	`position` integer NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_category_name_en_unique` ON `ppe_category` (`company_id`,`name_key_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_category_name_ar_unique` ON `ppe_category` (`company_id`,`name_key_ar`);--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_category_seed_unique` ON `ppe_category` (`company_id`,`seed_key`);--> statement-breakpoint
CREATE TABLE `ppe_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`file_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ppe_file_owner_idx` ON `ppe_file` (`owner_kind`,`owner_id`);--> statement-breakpoint
CREATE TABLE `ppe_issue` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`workforce_member_id` text NOT NULL,
	`item_id` text NOT NULL,
	`size` text NOT NULL,
	`quantity` integer NOT NULL,
	`issued_on` text NOT NULL,
	`expires_on` text,
	`serial` text,
	`note` text,
	`status` text NOT NULL,
	`receipt_method` text,
	`receipt_file_id` text,
	`receipt_at` integer,
	`receipt_by` text,
	`receipt_device` text,
	`returned_on` text,
	`return_condition` text,
	`return_note` text,
	`replaced_reason` text,
	`replaced_note` text,
	`void_reason` text,
	`closed_at` integer,
	`closed_by` text,
	`replaces_id` text,
	`split_from_id` text,
	`issued_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workforce_member_id`) REFERENCES `workforce_member`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `ppe_item`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`replaces_id`) REFERENCES `ppe_issue`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`split_from_id`) REFERENCES `ppe_issue`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ppe_issue_project_idx` ON `ppe_issue` (`project_id`,`status`,`expires_on`);--> statement-breakpoint
CREATE INDEX `ppe_issue_member_idx` ON `ppe_issue` (`workforce_member_id`,`status`);--> statement-breakpoint
CREATE INDEX `ppe_issue_replaces_idx` ON `ppe_issue` (`replaces_id`);--> statement-breakpoint
CREATE TABLE `ppe_item` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`category_id` text NOT NULL,
	`name_en` text NOT NULL,
	`name_ar` text NOT NULL,
	`name_key_en` text NOT NULL,
	`name_key_ar` text NOT NULL,
	`standard` text,
	`sizes` text NOT NULL,
	`service_life_days` integer,
	`notice_days` integer NOT NULL,
	`reusable` integer NOT NULL,
	`status` text NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`category_id`) REFERENCES `ppe_category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ppe_item_company_idx` ON `ppe_item` (`company_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_item_name_en_unique` ON `ppe_item` (`company_id`,`name_key_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_item_name_ar_unique` ON `ppe_item` (`company_id`,`name_key_ar`);--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_item_seed_unique` ON `ppe_item` (`company_id`,`seed_key`);--> statement-breakpoint
CREATE TABLE `ppe_stock` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`item_id` text NOT NULL,
	`size` text NOT NULL,
	`on_hand` integer NOT NULL,
	`threshold` integer DEFAULT 0 NOT NULL,
	`low_notified` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `ppe_item`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ppe_stock_on_hand_check" CHECK("ppe_stock"."on_hand" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ppe_stock_unique` ON `ppe_stock` (`project_id`,`item_id`,`size`);--> statement-breakpoint
CREATE TABLE `ppe_stock_movement` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`stock_id` text NOT NULL,
	`kind` text NOT NULL,
	`quantity` integer NOT NULL,
	`reason` text,
	`reference` text,
	`occurred_on` text NOT NULL,
	`issue_id` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	FOREIGN KEY (`stock_id`) REFERENCES `ppe_stock`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ppe_stock_movement_stock_idx` ON `ppe_stock_movement` (`stock_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ppe_stock_movement_issue_idx` ON `ppe_stock_movement` (`issue_id`);--> statement-breakpoint
CREATE TABLE `toolbox_talk` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`status` text NOT NULL,
	`topic_id` text,
	`topic_title` text NOT NULL,
	`topic_points` text NOT NULL,
	`category` text,
	`covered_points` text NOT NULL,
	`talk_date` text NOT NULL,
	`starts_at` integer NOT NULL,
	`duration_minutes` integer,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`conductor_id` text NOT NULL,
	`shift` text,
	`crew_text` text,
	`additional_topics` text NOT NULL,
	`discussion_notes` text,
	`questions` text NOT NULL,
	`copied_from_id` text,
	`started_at` integer,
	`started_by` text,
	`completed_at` integer,
	`completed_by` text,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	`addenda` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`topic_id`) REFERENCES `toolbox_talk_topic`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `toolbox_talk_number_unique` ON `toolbox_talk` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `toolbox_talk_project_date_idx` ON `toolbox_talk` (`project_id`,`talk_date`);--> statement-breakpoint
CREATE INDEX `toolbox_talk_project_status_idx` ON `toolbox_talk` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `toolbox_talk_conductor_idx` ON `toolbox_talk` (`conductor_id`);--> statement-breakpoint
CREATE TABLE `toolbox_talk_attendee` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`talk_id` text NOT NULL,
	`kind` text NOT NULL,
	`workforce_member_id` text,
	`user_id` text,
	`name` text NOT NULL,
	`alt_name` text,
	`employee_id` text,
	`company` text,
	`job_position` text,
	`attendance` text NOT NULL,
	`arrived_late` integer DEFAULT false NOT NULL,
	`note` text,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`talk_id`) REFERENCES `toolbox_talk`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `toolbox_talk_attendee_talk_idx` ON `toolbox_talk_attendee` (`talk_id`);--> statement-breakpoint
CREATE INDEX `toolbox_talk_attendee_member_idx` ON `toolbox_talk_attendee` (`workforce_member_id`);--> statement-breakpoint
CREATE INDEX `toolbox_talk_attendee_user_idx` ON `toolbox_talk_attendee` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `toolbox_talk_attendee_member_unique` ON `toolbox_talk_attendee` (`talk_id`,`workforce_member_id`) WHERE workforce_member_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `toolbox_talk_attendee_user_unique` ON `toolbox_talk_attendee` (`talk_id`,`user_id`) WHERE user_id IS NOT NULL;--> statement-breakpoint
CREATE TABLE `toolbox_talk_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`talk_id` text NOT NULL,
	`file_id` text NOT NULL,
	`kind` text NOT NULL,
	`caption` text,
	`removed_at` integer,
	`removed_by` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`talk_id`) REFERENCES `toolbox_talk`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `toolbox_talk_file_idx` ON `toolbox_talk_file` (`talk_id`);--> statement-breakpoint
CREATE TABLE `toolbox_talk_risk_assessment` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`talk_id` text NOT NULL,
	`revision_id` text NOT NULL,
	`series_id` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	FOREIGN KEY (`talk_id`) REFERENCES `toolbox_talk`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `toolbox_talk_risk_assessment_idx` ON `toolbox_talk_risk_assessment` (`talk_id`);--> statement-breakpoint
CREATE INDEX `toolbox_talk_risk_assessment_revision_idx` ON `toolbox_talk_risk_assessment` (`revision_id`);--> statement-breakpoint
CREATE TABLE `toolbox_talk_signature` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`talk_id` text NOT NULL,
	`attendee_id` text,
	`role` text NOT NULL,
	`method` text NOT NULL,
	`file_id` text,
	`reason` text,
	`signed_at` integer NOT NULL,
	`captured_by` text NOT NULL,
	`device` text,
	`cleared_at` integer,
	`cleared_by` text,
	FOREIGN KEY (`talk_id`) REFERENCES `toolbox_talk`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`attendee_id`) REFERENCES `toolbox_talk_attendee`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `toolbox_talk_signature_talk_idx` ON `toolbox_talk_signature` (`talk_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `toolbox_talk_signature_current_unique` ON `toolbox_talk_signature` (`talk_id`,`attendee_id`) WHERE cleared_at IS NULL AND attendee_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `toolbox_talk_signature_conductor_unique` ON `toolbox_talk_signature` (`talk_id`) WHERE cleared_at IS NULL AND role = 'conductor';--> statement-breakpoint
CREATE TABLE `toolbox_talk_topic` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`title` text NOT NULL,
	`key_points` text NOT NULL,
	`category` text NOT NULL,
	`duration_minutes` integer,
	`reference_file_id` text,
	`status` text NOT NULL,
	`search_key` text NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE INDEX `toolbox_talk_topic_company_idx` ON `toolbox_talk_topic` (`company_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `toolbox_talk_topic_seed_unique` ON `toolbox_talk_topic` (`company_id`,`seed_key`);