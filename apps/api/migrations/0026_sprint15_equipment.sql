CREATE TABLE `equipment` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`code` text NOT NULL,
	`code_key` text NOT NULL,
	`name` text NOT NULL,
	`search_key` text NOT NULL,
	`category_id` text NOT NULL,
	`manufacturer` text,
	`model` text,
	`serial` text,
	`serial_key` text,
	`year` integer,
	`capacity` text,
	`ownership` text NOT NULL,
	`owner_name` text,
	`description` text,
	`retired_at` integer,
	`retired_by` text,
	`retire_reason` text,
	`retire_note` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`category_id`) REFERENCES `equipment_category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_code_unique` ON `equipment` (`company_id`,`code_key`);--> statement-breakpoint
CREATE INDEX `equipment_serial_idx` ON `equipment` (`company_id`,`serial_key`);--> statement-breakpoint
CREATE INDEX `equipment_category_idx` ON `equipment` (`category_id`);--> statement-breakpoint
CREATE TABLE `equipment_assignment` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`project_id` text NOT NULL,
	`from_on` text NOT NULL,
	`to_on` text,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_zone_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_assignment_project_idx` ON `equipment_assignment` (`project_id`,`to_on`);--> statement-breakpoint
CREATE INDEX `equipment_assignment_equipment_idx` ON `equipment_assignment` (`equipment_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_assignment_open_unique` ON `equipment_assignment` (`project_id`,`equipment_id`) WHERE "equipment_assignment"."to_on" is null;--> statement-breakpoint
CREATE TABLE `equipment_category` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name_en` text,
	`name_ar` text,
	`name_key_en` text,
	`name_key_ar` text,
	`status` text NOT NULL,
	`default_schedules` text NOT NULL,
	`required_certificates` text NOT NULL,
	`position` integer NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_category_name_en_unique` ON `equipment_category` (`company_id`,`name_key_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_category_name_ar_unique` ON `equipment_category` (`company_id`,`name_key_ar`);--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_category_seed_unique` ON `equipment_category` (`company_id`,`seed_key`);--> statement-breakpoint
CREATE TABLE `equipment_certificate` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`type` text NOT NULL,
	`type_name` text,
	`number` text,
	`issuer` text NOT NULL,
	`issued_on` text NOT NULL,
	`expires_on` text,
	`replaces_id` text,
	`replaced_at` integer,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`replaces_id`) REFERENCES `equipment_certificate`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_certificate_equipment_idx` ON `equipment_certificate` (`equipment_id`,`expires_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_certificate_replaces_unique` ON `equipment_certificate` (`replaces_id`);--> statement-breakpoint
CREATE TABLE `equipment_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`file_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_file_owner_idx` ON `equipment_file` (`equipment_id`,`owner_kind`,`owner_id`);--> statement-breakpoint
CREATE TABLE `equipment_hold` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`project_id` text,
	`kind` text NOT NULL,
	`inspection_id` text,
	`description` text,
	`opened_at` integer NOT NULL,
	`opened_by` text NOT NULL,
	`closed_at` integer,
	`closed_by` text,
	`close_kind` text,
	`close_note` text,
	`evidence_kind` text,
	`evidence_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_hold_equipment_idx` ON `equipment_hold` (`equipment_id`,`closed_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_hold_inspection_unique` ON `equipment_hold` (`inspection_id`) WHERE "equipment_hold"."closed_at" is null;--> statement-breakpoint
CREATE TABLE `equipment_maintenance` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`project_id` text,
	`kind` text NOT NULL,
	`done_on` text NOT NULL,
	`description` text NOT NULL,
	`done_by` text NOT NULL,
	`reference` text,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_maintenance_equipment_idx` ON `equipment_maintenance` (`equipment_id`,`done_on`);--> statement-breakpoint
CREATE TABLE `equipment_schedule` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`template_id` text NOT NULL,
	`interval_unit` text NOT NULL,
	`interval_count` integer NOT NULL,
	`notice_days` integer NOT NULL,
	`first_due_on` text NOT NULL,
	`last_done_on` text,
	`last_inspection_id` text,
	`next_due_on` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`stopped_at` integer,
	`stopped_by` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_schedule_due_idx` ON `equipment_schedule` (`active`,`next_due_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_schedule_active_unique` ON `equipment_schedule` (`equipment_id`,`template_id`) WHERE "equipment_schedule"."active" = 1;--> statement-breakpoint
ALTER TABLE `inspection` ADD `subject_module` text;--> statement-breakpoint
ALTER TABLE `inspection` ADD `subject_id` text;--> statement-breakpoint
ALTER TABLE `inspection` ADD `subject_label` text;--> statement-breakpoint
ALTER TABLE `inspection` ADD `subject_verdict` text;--> statement-breakpoint
CREATE INDEX `inspection_subject_idx` ON `inspection` (`subject_module`,`subject_id`,`submitted_at`);