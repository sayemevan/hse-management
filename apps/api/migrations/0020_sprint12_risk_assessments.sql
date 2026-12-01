CREATE TABLE `risk_assessment` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`series_id` text NOT NULL,
	`number` integer NOT NULL,
	`revision` integer NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`scope` text NOT NULL,
	`references_text` text,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`work_start_on` text,
	`work_end_on` text,
	`owner_id` text NOT NULL,
	`status` text NOT NULL,
	`matrix_version` integer NOT NULL,
	`highest_initial` text,
	`highest_residual` text,
	`copied_from_id` text,
	`change_note` text,
	`submitted_at` integer,
	`submitted_by` text,
	`review_started_at` integer,
	`review_started_by` text,
	`returned_at` integer,
	`returned_by` text,
	`return_reason` text,
	`approved_at` integer,
	`approved_by` text,
	`approval_note` text,
	`self_approved` integer DEFAULT false NOT NULL,
	`review_due_on` text,
	`superseded_at` integer,
	`superseded_by_id` text,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	`retired_at` integer,
	`retired_by` text,
	`retire_reason` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_zone_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `risk_assessment_number_unique` ON `risk_assessment` (`project_id`,`number`,`revision`);--> statement-breakpoint
CREATE INDEX `risk_assessment_series_idx` ON `risk_assessment` (`series_id`,`revision`);--> statement-breakpoint
CREATE INDEX `risk_assessment_project_idx` ON `risk_assessment` (`company_id`,`project_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `risk_assessment_open_unique` ON `risk_assessment` (`series_id`) WHERE status in ('draft', 'submitted') and cancelled_at is null;--> statement-breakpoint
CREATE TABLE `risk_assessment_control` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`hazard_id` text NOT NULL,
	`position` integer NOT NULL,
	`level` text NOT NULL,
	`description` text NOT NULL,
	`status` text NOT NULL,
	`responsible_user_id` text,
	`responsible_name` text,
	`due_kind` text,
	`due_on` text,
	`origin_id` text,
	FOREIGN KEY (`assessment_id`) REFERENCES `risk_assessment`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`hazard_id`) REFERENCES `risk_assessment_hazard`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `risk_assessment_control_idx` ON `risk_assessment_control` (`assessment_id`);--> statement-breakpoint
CREATE INDEX `risk_assessment_control_origin_idx` ON `risk_assessment_control` (`origin_id`);--> statement-breakpoint
CREATE TABLE `risk_assessment_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`file_id` text NOT NULL,
	`caption` text,
	`removed_at` integer,
	`removed_by` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`assessment_id`) REFERENCES `risk_assessment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `risk_assessment_file_idx` ON `risk_assessment_file` (`assessment_id`);--> statement-breakpoint
CREATE TABLE `risk_assessment_hazard` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`step_id` text NOT NULL,
	`position` integer NOT NULL,
	`hazard_type_id` text NOT NULL,
	`description` text NOT NULL,
	`persons_at_risk` text NOT NULL,
	`initial_likelihood` integer,
	`initial_consequence` integer,
	`initial_score` integer,
	`initial_band` text,
	`initial_band_label` text,
	`residual_likelihood` integer,
	`residual_consequence` integer,
	`residual_score` integer,
	`residual_band` text,
	`residual_band_label` text,
	`origin_id` text,
	FOREIGN KEY (`assessment_id`) REFERENCES `risk_assessment`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`step_id`) REFERENCES `risk_assessment_step`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`hazard_type_id`) REFERENCES `risk_hazard_type`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `risk_assessment_hazard_idx` ON `risk_assessment_hazard` (`assessment_id`);--> statement-breakpoint
CREATE INDEX `risk_assessment_hazard_type_idx` ON `risk_assessment_hazard` (`hazard_type_id`);--> statement-breakpoint
CREATE TABLE `risk_assessment_member` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`position` integer NOT NULL,
	`user_id` text,
	`workforce_member_id` text,
	`name` text NOT NULL,
	`company` text,
	`role` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	FOREIGN KEY (`assessment_id`) REFERENCES `risk_assessment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `risk_assessment_member_idx` ON `risk_assessment_member` (`assessment_id`);--> statement-breakpoint
CREATE TABLE `risk_assessment_step` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`origin_id` text,
	FOREIGN KEY (`assessment_id`) REFERENCES `risk_assessment`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `risk_assessment_step_idx` ON `risk_assessment_step` (`assessment_id`);--> statement-breakpoint
CREATE TABLE `risk_hazard_type` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name_en` text,
	`name_ar` text,
	`name_key_en` text,
	`name_key_ar` text,
	`position` integer NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE INDEX `risk_hazard_type_company_idx` ON `risk_hazard_type` (`company_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `risk_hazard_type_seed_unique` ON `risk_hazard_type` (`company_id`,`seed_key`);