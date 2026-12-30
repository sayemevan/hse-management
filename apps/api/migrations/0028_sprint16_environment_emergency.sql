CREATE TABLE `emergency_contact` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`contact_group` text NOT NULL,
	`role` text NOT NULL,
	`role_name` text,
	`user_id` text,
	`workforce_member_id` text,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`phone_alt` text,
	`hours` text,
	`note` text,
	`position` integer NOT NULL,
	`removed_at` integer,
	`removed_by` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `emergency_contact_project_idx` ON `emergency_contact` (`project_id`,`position`);--> statement-breakpoint
CREATE TABLE `emergency_drill` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`status` text NOT NULL,
	`scenario_key` text,
	`scenario_title` text,
	`assembly_points` text NOT NULL,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`coordinator_id` text NOT NULL,
	`observer_ids` text NOT NULL,
	`announced` integer NOT NULL,
	`objectives` text,
	`planned_at` integer,
	`held_at` integer,
	`alarm_at` integer,
	`accounted_at` integer,
	`ended_at` integer,
	`alarm_heard` text,
	`routes_clear` text,
	`equipment_worked` text,
	`counts_as_evacuation` integer DEFAULT false NOT NULL,
	`result` text,
	`went_well` text,
	`went_badly` text,
	`closed_at` integer,
	`closed_by` text,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_zone_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_drill_number_unique` ON `emergency_drill` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `emergency_drill_type_idx` ON `emergency_drill` (`project_id`,`type`,`status`);--> statement-breakpoint
CREATE INDEX `emergency_drill_planned_idx` ON `emergency_drill` (`project_id`,`planned_at`);--> statement-breakpoint
CREATE TABLE `emergency_drill_participant` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`drill_id` text NOT NULL,
	`kind` text NOT NULL,
	`workforce_member_id` text,
	`user_id` text,
	`name` text NOT NULL,
	`alt_name` text,
	`employee_id` text,
	`company` text,
	`job_position` text,
	`head_count` integer,
	`result` text NOT NULL,
	`note` text,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`drill_id`) REFERENCES `emergency_drill`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `emergency_drill_participant_drill_idx` ON `emergency_drill_participant` (`drill_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_drill_participant_member_unique` ON `emergency_drill_participant` (`drill_id`,`workforce_member_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_drill_participant_user_unique` ON `emergency_drill_participant` (`drill_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `emergency_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`file_id` text NOT NULL,
	`removed_at` integer,
	`removed_by` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `emergency_file_owner_idx` ON `emergency_file` (`owner_id`);--> statement-breakpoint
CREATE TABLE `emergency_improvement` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`seq` integer NOT NULL,
	`text` text NOT NULL,
	`no_action_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_improvement_seq_unique` ON `emergency_improvement` (`owner_id`,`seq`);--> statement-breakpoint
CREATE TABLE `emergency_plan` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`revision` integer NOT NULL,
	`status` text NOT NULL,
	`language` text NOT NULL,
	`content` text NOT NULL,
	`change_note` text,
	`fire_interval_months` integer NOT NULL,
	`evacuation_interval_months` integer NOT NULL,
	`review_on` text,
	`editor_ids` text NOT NULL,
	`submitted_at` integer,
	`submitted_by` text,
	`returned_at` integer,
	`returned_by` text,
	`return_reason` text,
	`approved_at` integer,
	`approved_by` text,
	`self_approved` integer DEFAULT false NOT NULL,
	`superseded_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_plan_revision_unique` ON `emergency_plan` (`project_id`,`revision`);--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_plan_open_unique` ON `emergency_plan` (`project_id`) WHERE "emergency_plan"."status" in ('draft', 'submitted');--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_plan_approved_unique` ON `emergency_plan` (`project_id`) WHERE "emergency_plan"."status" = 'approved';--> statement-breakpoint
CREATE INDEX `emergency_plan_status_idx` ON `emergency_plan` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `emergency_plan_review_idx` ON `emergency_plan` (`status`,`review_on`);--> statement-breakpoint
CREATE TABLE `emergency_response` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`started_by` text NOT NULL,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`ended_at` integer,
	`services` text,
	`evacuated` integer,
	`accounted_for` text,
	`plan_followed` text,
	`plan_note` text,
	`plan_revision_id` text,
	`outcome` text,
	`lessons` text,
	`safety_event_id` text,
	`no_event_reason` text,
	`close_kind` text,
	`close_reason` text,
	`closed_at` integer,
	`closed_by` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_zone_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_revision_id`) REFERENCES `emergency_plan`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_response_number_unique` ON `emergency_response` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `emergency_response_status_idx` ON `emergency_response` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `emergency_response_event_idx` ON `emergency_response` (`safety_event_id`);--> statement-breakpoint
CREATE TABLE `emergency_response_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`response_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text,
	`happened_at` integer NOT NULL,
	`corrects_id` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`response_id`) REFERENCES `emergency_response`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `emergency_response_entry_idx` ON `emergency_response_entry` (`response_id`,`happened_at`);--> statement-breakpoint
CREATE TABLE `waste_record` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`project_id` text NOT NULL,
	`number` integer NOT NULL,
	`collected_on` text NOT NULL,
	`type_id` text NOT NULL,
	`type_name_en` text,
	`type_name_ar` text,
	`hazardous` integer NOT NULL,
	`quantity` real NOT NULL,
	`unit` text NOT NULL,
	`collector` text,
	`vehicle_plate` text,
	`destination` text,
	`treatment` text NOT NULL,
	`document_number` text,
	`search_key` text NOT NULL,
	`area_id` text,
	`location_id` text,
	`work_zone_id` text,
	`note` text,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`type_id`) REFERENCES `waste_type`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`location_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_zone_id`) REFERENCES `place`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waste_record_number_unique` ON `waste_record` (`project_id`,`number`);--> statement-breakpoint
CREATE INDEX `waste_record_collected_idx` ON `waste_record` (`project_id`,`collected_on`);--> statement-breakpoint
CREATE INDEX `waste_record_hazardous_idx` ON `waste_record` (`project_id`,`hazardous`);--> statement-breakpoint
CREATE TABLE `waste_record_file` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`record_id` text NOT NULL,
	`file_id` text NOT NULL,
	`kind` text NOT NULL,
	`removed_at` integer,
	`removed_by` text,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`record_id`) REFERENCES `waste_record`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `waste_record_file_record_idx` ON `waste_record_file` (`record_id`,`kind`);--> statement-breakpoint
CREATE TABLE `waste_type` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name_en` text,
	`name_ar` text,
	`name_key_en` text,
	`name_key_ar` text,
	`hazardous` integer NOT NULL,
	`unit` text NOT NULL,
	`status` text NOT NULL,
	`position` integer NOT NULL,
	`seed_key` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waste_type_name_en_unique` ON `waste_type` (`company_id`,`name_key_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `waste_type_name_ar_unique` ON `waste_type` (`company_id`,`name_key_ar`);--> statement-breakpoint
CREATE UNIQUE INDEX `waste_type_seed_unique` ON `waste_type` (`company_id`,`seed_key`);--> statement-breakpoint
CREATE TABLE `safety_event_spill` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`event_id` text NOT NULL,
	`substance` text NOT NULL,
	`product_name` text,
	`quantity` real,
	`unit` text,
	`quantity_unknown` integer NOT NULL,
	`reached` text NOT NULL,
	`contained` text NOT NULL,
	`clean_up` text,
	`recovered` real,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`event_id`) REFERENCES `safety_event`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `safety_event_spill_event_unique` ON `safety_event_spill` (`event_id`);--> statement-breakpoint
CREATE TABLE `seed_mark` (
	`company_id` text NOT NULL,
	`key` text NOT NULL,
	`skipped` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`company_id`, `key`)
);
--> statement-breakpoint
ALTER TABLE `action` ADD `topic` text;--> statement-breakpoint
CREATE INDEX `action_topic_idx` ON `action` (`project_id`,`topic`,`status`);--> statement-breakpoint
ALTER TABLE `equipment_category` ADD `emergency` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `safety_event` ADD `environment_kind` text;--> statement-breakpoint
CREATE INDEX `safety_event_environment_idx` ON `safety_event` (`project_id`,`environment_kind`,`status`);--> statement-breakpoint
ALTER TABLE `safety_event_type` ADD `environment_kind` text;