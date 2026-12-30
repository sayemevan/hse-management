-- Sprint 14 (approved D-71, D-72). Eight permissions (O-248, O-259), listed after
-- projects.permits.manage. The platform permissions move down eight places so `sort_order`
-- follows PERMISSIONS in the shared package. Then: toolbox talks are never deleted and a
-- Completed talk never changes except for appended addenda (T-117, Doc 24 rules 4 and 5); PPE
-- issues and stock movements are never deleted and an issue's identity never changes (T-124,
-- Doc 26 rule 4).
UPDATE `permission` SET `sort_order` = `sort_order` + 8 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('toolbox_talks.settings.manage', 'toolbox_talks', 'company', 1, 57),
  ('projects.toolbox_talks.view', 'projects', 'project', 1, 58),
  ('projects.toolbox_talks.conduct', 'projects', 'project', 1, 59),
  ('projects.toolbox_talks.manage', 'projects', 'project', 1, 60),
  ('ppe.settings.manage', 'ppe', 'company', 1, 61),
  ('projects.ppe.view', 'projects', 'project', 1, 62),
  ('projects.ppe.issue', 'projects', 'project', 1, 63),
  ('projects.ppe.stock', 'projects', 'project', 1, 64);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'toolbox_talks.settings.manage'),
  ('hse_director', 'toolbox_talks.settings.manage'),
  ('hse_manager', 'toolbox_talks.settings.manage'),
  ('company_administrator', 'projects.toolbox_talks.view'),
  ('hse_director', 'projects.toolbox_talks.view'),
  ('hse_manager', 'projects.toolbox_talks.view'),
  ('project_manager', 'projects.toolbox_talks.view'),
  ('safety_officer', 'projects.toolbox_talks.view'),
  ('site_engineer', 'projects.toolbox_talks.view'),
  ('supervisor', 'projects.toolbox_talks.view'),
  ('foreman', 'projects.toolbox_talks.view'),
  ('inspector', 'projects.toolbox_talks.view'),
  ('worker', 'projects.toolbox_talks.view'),
  ('client', 'projects.toolbox_talks.view'),
  ('consultant', 'projects.toolbox_talks.view'),
  ('auditor', 'projects.toolbox_talks.view'),
  ('company_administrator', 'projects.toolbox_talks.conduct'),
  ('hse_director', 'projects.toolbox_talks.conduct'),
  ('hse_manager', 'projects.toolbox_talks.conduct'),
  ('project_manager', 'projects.toolbox_talks.conduct'),
  ('safety_officer', 'projects.toolbox_talks.conduct'),
  ('site_engineer', 'projects.toolbox_talks.conduct'),
  ('supervisor', 'projects.toolbox_talks.conduct'),
  ('foreman', 'projects.toolbox_talks.conduct'),
  ('company_administrator', 'projects.toolbox_talks.manage'),
  ('hse_director', 'projects.toolbox_talks.manage'),
  ('hse_manager', 'projects.toolbox_talks.manage'),
  ('project_manager', 'projects.toolbox_talks.manage'),
  ('safety_officer', 'projects.toolbox_talks.manage'),
  ('company_administrator', 'ppe.settings.manage'),
  ('hse_director', 'ppe.settings.manage'),
  ('hse_manager', 'ppe.settings.manage'),
  ('company_administrator', 'projects.ppe.view'),
  ('hse_director', 'projects.ppe.view'),
  ('hse_manager', 'projects.ppe.view'),
  ('project_manager', 'projects.ppe.view'),
  ('safety_officer', 'projects.ppe.view'),
  ('site_engineer', 'projects.ppe.view'),
  ('supervisor', 'projects.ppe.view'),
  ('foreman', 'projects.ppe.view'),
  ('inspector', 'projects.ppe.view'),
  ('auditor', 'projects.ppe.view'),
  ('company_administrator', 'projects.ppe.issue'),
  ('hse_director', 'projects.ppe.issue'),
  ('hse_manager', 'projects.ppe.issue'),
  ('project_manager', 'projects.ppe.issue'),
  ('safety_officer', 'projects.ppe.issue'),
  ('supervisor', 'projects.ppe.issue'),
  ('foreman', 'projects.ppe.issue'),
  ('company_administrator', 'projects.ppe.stock'),
  ('hse_director', 'projects.ppe.stock'),
  ('hse_manager', 'projects.ppe.stock'),
  ('project_manager', 'projects.ppe.stock'),
  ('safety_officer', 'projects.ppe.stock');
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_no_delete` BEFORE DELETE ON `toolbox_talk`
BEGIN
  SELECT RAISE(ABORT, 'toolbox talks are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_completed_read_only` BEFORE UPDATE ON `toolbox_talk`
  WHEN OLD.`status` = 'completed' AND (
    NEW.`project_id` IS NOT OLD.`project_id` OR
    NEW.`number` IS NOT OLD.`number` OR
    NEW.`status` IS NOT OLD.`status` OR
    NEW.`topic_id` IS NOT OLD.`topic_id` OR
    NEW.`topic_title` IS NOT OLD.`topic_title` OR
    NEW.`topic_points` IS NOT OLD.`topic_points` OR
    NEW.`category` IS NOT OLD.`category` OR
    NEW.`covered_points` IS NOT OLD.`covered_points` OR
    NEW.`talk_date` IS NOT OLD.`talk_date` OR
    NEW.`starts_at` IS NOT OLD.`starts_at` OR
    NEW.`duration_minutes` IS NOT OLD.`duration_minutes` OR
    NEW.`area_id` IS NOT OLD.`area_id` OR
    NEW.`location_id` IS NOT OLD.`location_id` OR
    NEW.`work_zone_id` IS NOT OLD.`work_zone_id` OR
    NEW.`conductor_id` IS NOT OLD.`conductor_id` OR
    NEW.`shift` IS NOT OLD.`shift` OR
    NEW.`crew_text` IS NOT OLD.`crew_text` OR
    NEW.`additional_topics` IS NOT OLD.`additional_topics` OR
    NEW.`discussion_notes` IS NOT OLD.`discussion_notes` OR
    NEW.`questions` IS NOT OLD.`questions` OR
    NEW.`started_at` IS NOT OLD.`started_at` OR
    NEW.`completed_at` IS NOT OLD.`completed_at` OR
    NEW.`completed_by` IS NOT OLD.`completed_by` OR
    NEW.`cancelled_at` IS NOT OLD.`cancelled_at` OR
    NEW.`cancel_reason` IS NOT OLD.`cancel_reason` OR
    substr(NEW.`addenda`, 1, length(OLD.`addenda`) - 1) IS NOT substr(OLD.`addenda`, 1, length(OLD.`addenda`) - 1)
  )
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_attendee_completed_insert` BEFORE INSERT ON `toolbox_talk_attendee`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = NEW.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_attendee_completed_update` BEFORE UPDATE ON `toolbox_talk_attendee`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_attendee_completed_delete` BEFORE DELETE ON `toolbox_talk_attendee`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_signature_completed_insert` BEFORE INSERT ON `toolbox_talk_signature`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = NEW.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_signature_completed_update` BEFORE UPDATE ON `toolbox_talk_signature`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_signature_completed_delete` BEFORE DELETE ON `toolbox_talk_signature`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_risk_assessment_completed_insert` BEFORE INSERT ON `toolbox_talk_risk_assessment`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = NEW.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_risk_assessment_completed_update` BEFORE UPDATE ON `toolbox_talk_risk_assessment`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_risk_assessment_completed_delete` BEFORE DELETE ON `toolbox_talk_risk_assessment`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_file_completed_insert` BEFORE INSERT ON `toolbox_talk_file`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = NEW.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_file_completed_update` BEFORE UPDATE ON `toolbox_talk_file`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_file_completed_delete` BEFORE DELETE ON `toolbox_talk_file`
  WHEN (SELECT `status` FROM `toolbox_talk` WHERE `id` = OLD.`talk_id`) = 'completed'
BEGIN
  SELECT RAISE(ABORT, 'completed toolbox talks are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `toolbox_talk_signature_no_delete` BEFORE DELETE ON `toolbox_talk_signature`
BEGIN
  SELECT RAISE(ABORT, 'signatures are cleared, never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `ppe_issue_no_delete` BEFORE DELETE ON `ppe_issue`
BEGIN
  SELECT RAISE(ABORT, 'ppe issue history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `ppe_stock_movement_no_delete` BEFORE DELETE ON `ppe_stock_movement`
BEGIN
  SELECT RAISE(ABORT, 'ppe stock movements are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `ppe_stock_movement_no_update` BEFORE UPDATE ON `ppe_stock_movement`
BEGIN
  SELECT RAISE(ABORT, 'ppe stock movements never change');
END;
--> statement-breakpoint
CREATE TRIGGER `ppe_issue_identity` BEFORE UPDATE ON `ppe_issue`
  WHEN NEW.`workforce_member_id` IS NOT OLD.`workforce_member_id`
    OR NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`item_id` IS NOT OLD.`item_id`
    OR NEW.`size` IS NOT OLD.`size`
    OR NEW.`issued_on` IS NOT OLD.`issued_on`
    OR NEW.`issued_by` IS NOT OLD.`issued_by`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`quantity` > OLD.`quantity`
    OR (NEW.`quantity` < OLD.`quantity` AND (OLD.`status` <> 'issued' OR NEW.`status` <> 'issued'))
BEGIN
  SELECT RAISE(ABORT, 'ppe issue identity never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `ppe_issue_closed_read_only` BEFORE UPDATE ON `ppe_issue`
  WHEN OLD.`status` <> 'issued'
BEGIN
  SELECT RAISE(ABORT, 'closed ppe issues are read-only');
END;
