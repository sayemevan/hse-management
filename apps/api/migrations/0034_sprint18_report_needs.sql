ALTER TABLE `report_run` ADD `needs` text;--> statement-breakpoint
DROP TRIGGER `report_run_request`;--> statement-breakpoint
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
    OR NEW.`needs` IS NOT OLD.`needs`
    OR NEW.`record_id` IS NOT OLD.`record_id`
    OR NEW.`record_reference` IS NOT OLD.`record_reference`
    OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
  SELECT RAISE(ABORT, 'a report keeps what was asked for');
END;
