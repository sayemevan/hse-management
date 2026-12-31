CREATE TABLE `report_run` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`user_id` text NOT NULL,
	`report_key` text NOT NULL,
	`format` text NOT NULL,
	`language` text NOT NULL,
	`filters` text NOT NULL,
	`date_from` text,
	`date_to` text,
	`project_ids` text,
	`record_id` text,
	`record_reference` text,
	`state` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`row_count` integer,
	`file_id` text,
	`file_name` text,
	`size_bytes` integer,
	`checksum` text,
	`error_code` text,
	`file_removed_at` integer,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `report_run_user_idx` ON `report_run` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `report_run_state_idx` ON `report_run` (`state`,`created_at`);--> statement-breakpoint
CREATE TRIGGER `report_run_finished` BEFORE UPDATE ON `report_run`
  WHEN OLD.`state` IN ('ready', 'failed') AND (
    OLD.`file_removed_at` IS NOT NULL
    OR NEW.`file_removed_at` IS NULL
    OR NEW.`state` IS NOT OLD.`state`
    OR NEW.`row_count` IS NOT OLD.`row_count`
    OR NEW.`file_id` IS NOT OLD.`file_id`
    OR NEW.`file_name` IS NOT OLD.`file_name`
    OR NEW.`size_bytes` IS NOT OLD.`size_bytes`
    OR NEW.`checksum` IS NOT OLD.`checksum`
    OR NEW.`error_code` IS NOT OLD.`error_code`
    OR NEW.`attempts` IS NOT OLD.`attempts`
    OR NEW.`started_at` IS NOT OLD.`started_at`
    OR NEW.`finished_at` IS NOT OLD.`finished_at`
  )
BEGIN
  SELECT RAISE(ABORT, 'a finished report never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `report_run_request` BEFORE UPDATE ON `report_run`
  WHEN NEW.`company_id` IS NOT OLD.`company_id`
    OR NEW.`user_id` IS NOT OLD.`user_id`
    OR NEW.`report_key` IS NOT OLD.`report_key`
    OR NEW.`format` IS NOT OLD.`format`
    OR NEW.`language` IS NOT OLD.`language`
    OR NEW.`filters` IS NOT OLD.`filters`
    OR NEW.`date_from` IS NOT OLD.`date_from`
    OR NEW.`date_to` IS NOT OLD.`date_to`
    OR NEW.`project_ids` IS NOT OLD.`project_ids`
    OR NEW.`record_id` IS NOT OLD.`record_id`
    OR NEW.`record_reference` IS NOT OLD.`record_reference`
    OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
  SELECT RAISE(ABORT, 'a report keeps what was asked for');
END;
