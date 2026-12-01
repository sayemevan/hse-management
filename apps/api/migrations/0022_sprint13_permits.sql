CREATE TABLE `permit` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`template_id` text NOT NULL,
	`template_version_id` text NOT NULL,
	`category` text NOT NULL,
	`status` text NOT NULL,
	`description` text NOT NULL,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`starts_at` integer,
	`ends_at` integer,
	`original_ends_at` integer,
	`extension_count` integer DEFAULT 0 NOT NULL,
	`requester_id` text NOT NULL,
	`person_in_charge_id` text,
	`contractor` text,
	`equipment` text,
	`field_values` text NOT NULL,
	`copied_from_id` text,
	`current_step` integer DEFAULT 0 NOT NULL,
	`round` integer DEFAULT 0 NOT NULL,
	`submitted_at` integer,
	`submitted_by` text,
	`review_started_at` integer,
	`review_started_by` text,
	`changes_requested_at` integer,
	`changes_requested_by` text,
	`changes_requested_reason` text,
	`rejected_at` integer,
	`rejected_by` text,
	`rejected_reason` text,
	`approved_at` integer,
	`activated_at` integer,
	`activated_by` text,
	`activation_confirmations` text,
	`suspended` integer DEFAULT false NOT NULL,
	`closure_requested_at` integer,
	`closure_requested_by` text,
	`closure_request_note` text,
	`closed_at` integer,
	`closed_by` text,
	`closing_note` text,
	`expired_at` integer,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	`risk_assessment_attention` integer DEFAULT false NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`template_id`) REFERENCES `permit_template`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`template_version_id`) REFERENCES `permit_template_version`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_zone_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `permit_number_unique` ON `permit` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `permit_project_idx` ON `permit` (`company_id`,`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `permit_ends_idx` ON `permit` (`status`,`ends_at`);--> statement-breakpoint
CREATE INDEX `permit_requester_idx` ON `permit` (`company_id`,`requester_id`);--> statement-breakpoint
CREATE INDEX `permit_template_idx` ON `permit` (`template_id`);--> statement-breakpoint
CREATE TABLE `permit_approval` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`step_key` text NOT NULL,
	`step_index` integer NOT NULL,
	`round` integer NOT NULL,
	`decision` text NOT NULL,
	`comment` text,
	`conditions` text NOT NULL,
	`decided_by` text NOT NULL,
	`decided_at` integer NOT NULL,
	`voided_at` integer,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_approval_idx` ON `permit_approval` (`permit_id`,`round`);--> statement-breakpoint
CREATE UNIQUE INDEX `permit_approval_step_unique` ON `permit_approval` (`permit_id`,`round`,`step_index`) WHERE decision = 'approved';--> statement-breakpoint
CREATE TABLE `permit_check` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`occasion` text NOT NULL,
	`item_key` text NOT NULL,
	`answer` text,
	`reading` real,
	`note` text,
	`passed` integer NOT NULL,
	`answered_by` text NOT NULL,
	`answered_at` integer NOT NULL,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_check_idx` ON `permit_check` (`permit_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `permit_check_unique` ON `permit_check` (`permit_id`,`occasion`,`item_key`);--> statement-breakpoint
CREATE TABLE `permit_crew` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`position` integer NOT NULL,
	`workforce_member_id` text,
	`name` text NOT NULL,
	`company` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_crew_idx` ON `permit_crew` (`permit_id`);--> statement-breakpoint
CREATE TABLE `permit_extension` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`from_ends_at` integer NOT NULL,
	`to_ends_at` integer NOT NULL,
	`reason` text NOT NULL,
	`extended_by` text NOT NULL,
	`extended_at` integer NOT NULL,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_extension_idx` ON `permit_extension` (`permit_id`);--> statement-breakpoint
CREATE TABLE `permit_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`file_id` text NOT NULL,
	`slot` text NOT NULL,
	`removed_at` integer,
	`removed_by` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_file_idx` ON `permit_file` (`permit_id`);--> statement-breakpoint
CREATE TABLE `permit_risk_assessment` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`revision_id` text NOT NULL,
	`series_id` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_risk_assessment_idx` ON `permit_risk_assessment` (`permit_id`);--> statement-breakpoint
CREATE INDEX `permit_risk_assessment_revision_idx` ON `permit_risk_assessment` (`revision_id`);--> statement-breakpoint
CREATE TABLE `permit_suspension` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`permit_id` text NOT NULL,
	`reason` text NOT NULL,
	`suspended_at` integer NOT NULL,
	`suspended_by` text NOT NULL,
	`resumed_at` integer,
	`resumed_by` text,
	`resume_note` text,
	FOREIGN KEY (`permit_id`) REFERENCES `permit`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permit_suspension_idx` ON `permit_suspension` (`permit_id`);--> statement-breakpoint
CREATE TABLE `permit_template` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name_en` text NOT NULL,
	`name_ar` text NOT NULL,
	`name_key_en` text NOT NULL,
	`name_key_ar` text NOT NULL,
	`description_en` text,
	`description_ar` text,
	`category` text NOT NULL,
	`status` text NOT NULL,
	`published_version_id` text,
	`seed_key` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE INDEX `permit_template_company_idx` ON `permit_template` (`company_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `permit_template_name_en_unique` ON `permit_template` (`company_id`,`name_key_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `permit_template_name_ar_unique` ON `permit_template` (`company_id`,`name_key_ar`);--> statement-breakpoint
CREATE UNIQUE INDEX `permit_template_seed_unique` ON `permit_template` (`company_id`,`seed_key`);--> statement-breakpoint
CREATE TABLE `permit_template_version` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`template_id` text NOT NULL,
	`version_no` integer NOT NULL,
	`state` text NOT NULL,
	`content` text NOT NULL,
	`change_note` text,
	`published_at` integer,
	`published_by` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`template_id`) REFERENCES `permit_template`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `permit_template_version_no_unique` ON `permit_template_version` (`template_id`,`version_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `permit_template_version_draft_unique` ON `permit_template_version` (`template_id`) WHERE state = 'draft';