-- Sprint 17 (approved D-80, D-81). Seven permissions (O-326), listed after
-- projects.emergency.approve; the platform permissions move down seven places so `sort_order`
-- follows PERMISSIONS in the shared package. Documents and their versions are never deleted, and a
-- version never changes (Doc 29 rules 3 and 4, T-153). Then `search_key` is filled (T-159) with the
-- same replacements as normalizeSearchText, and existing keys get Arabic-Indic and Persian digits as
-- 0-9 (T-160). Three "closed record" triggers are taken off for their own table's fill and put back.
UPDATE `permission` SET `sort_order` = `sort_order` + 7 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('documents.view', 'documents', 'company', 1, 80),
  ('documents.manage', 'documents', 'company', 1, 81),
  ('documents.settings.manage', 'documents', 'company', 1, 82),
  ('documents.restore', 'documents', 'company', 1, 83),
  ('projects.documents.view', 'projects', 'project', 1, 84),
  ('projects.documents.upload', 'projects', 'project', 1, 85),
  ('projects.documents.manage', 'projects', 'project', 1, 86);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'documents.view'),
  ('hse_director', 'documents.view'),
  ('hse_manager', 'documents.view'),
  ('project_manager', 'documents.view'),
  ('safety_officer', 'documents.view'),
  ('site_engineer', 'documents.view'),
  ('supervisor', 'documents.view'),
  ('foreman', 'documents.view'),
  ('inspector', 'documents.view'),
  ('worker', 'documents.view'),
  ('auditor', 'documents.view'),
  ('company_administrator', 'documents.manage'),
  ('hse_director', 'documents.manage'),
  ('hse_manager', 'documents.manage'),
  ('company_administrator', 'documents.settings.manage'),
  ('hse_director', 'documents.settings.manage'),
  ('hse_manager', 'documents.settings.manage'),
  ('company_administrator', 'documents.restore'),
  ('company_administrator', 'projects.documents.view'),
  ('hse_director', 'projects.documents.view'),
  ('hse_manager', 'projects.documents.view'),
  ('project_manager', 'projects.documents.view'),
  ('safety_officer', 'projects.documents.view'),
  ('site_engineer', 'projects.documents.view'),
  ('supervisor', 'projects.documents.view'),
  ('foreman', 'projects.documents.view'),
  ('inspector', 'projects.documents.view'),
  ('worker', 'projects.documents.view'),
  ('client', 'projects.documents.view'),
  ('consultant', 'projects.documents.view'),
  ('auditor', 'projects.documents.view'),
  ('company_administrator', 'projects.documents.upload'),
  ('hse_director', 'projects.documents.upload'),
  ('hse_manager', 'projects.documents.upload'),
  ('project_manager', 'projects.documents.upload'),
  ('safety_officer', 'projects.documents.upload'),
  ('site_engineer', 'projects.documents.upload'),
  ('supervisor', 'projects.documents.upload'),
  ('consultant', 'projects.documents.upload'),
  ('company_administrator', 'projects.documents.manage'),
  ('hse_director', 'projects.documents.manage'),
  ('hse_manager', 'projects.documents.manage'),
  ('project_manager', 'projects.documents.manage'),
  ('safety_officer', 'projects.documents.manage');
--> statement-breakpoint
CREATE TRIGGER `document_no_delete` BEFORE DELETE ON `document`
BEGIN
  SELECT RAISE(ABORT, 'documents are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `document_identity` BEFORE UPDATE ON `document`
  WHEN NEW.`company_id` IS NOT OLD.`company_id`
    OR NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`number` IS NOT OLD.`number`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`created_by` IS NOT OLD.`created_by`
BEGIN
  SELECT RAISE(ABORT, 'a document keeps its number and library');
END;
--> statement-breakpoint
CREATE TRIGGER `document_version_no_delete` BEFORE DELETE ON `document_version`
BEGIN
  SELECT RAISE(ABORT, 'document versions are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `document_version_no_update` BEFORE UPDATE ON `document_version`
BEGIN
  SELECT RAISE(ABORT, 'document versions never change');
END;
--> statement-breakpoint
UPDATE `project` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(coalesce(`code`, '') || ' ' || coalesce(`name`, '') || ' ' || coalesce(`client_name`, '')), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
UPDATE `inspection` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(coalesce((SELECT coalesce(t.`name_en`, '') || ' ' || coalesce(t.`name_ar`, '') FROM `inspection_template` t WHERE t.`id` = `inspection`.`template_id`), '') || ' ' || coalesce(`subject_label`, '')), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
UPDATE `risk_assessment` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`title`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
UPDATE `safety_event` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`title`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
UPDATE `toolbox_talk` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(coalesce(json_extract(`topic_title`, '$.en'), '') || ' ' || coalesce(json_extract(`topic_title`, '$.ar'), '') || ' ' || coalesce(`crew_text`, '')), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
DROP TRIGGER `permit_closed_read_only`;
--> statement-breakpoint
UPDATE `permit` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`description`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
CREATE TRIGGER `permit_closed_read_only` BEFORE UPDATE ON `permit`
  WHEN OLD.`status` = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
DROP TRIGGER `emergency_drill_closed`;
--> statement-breakpoint
UPDATE `emergency_drill` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`title`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' '));
--> statement-breakpoint
CREATE TRIGGER `emergency_drill_closed` BEFORE UPDATE ON `emergency_drill`
  WHEN OLD.`status` = 'closed' OR OLD.`cancelled_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'drill is closed');
END;
--> statement-breakpoint
UPDATE `workforce_member` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`search_key`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' ')) WHERE `search_key` GLOB '*[٠-٩۰-۹]*';
--> statement-breakpoint
UPDATE `action` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`search_key`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' ')) WHERE `search_key` GLOB '*[٠-٩۰-۹]*';
--> statement-breakpoint
UPDATE `equipment` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`search_key`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' ')) WHERE `search_key` GLOB '*[٠-٩۰-۹]*';
--> statement-breakpoint
UPDATE `toolbox_talk_topic` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`search_key`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' ')) WHERE `search_key` GLOB '*[٠-٩۰-۹]*';
--> statement-breakpoint
DROP TRIGGER `waste_record_voided`;
--> statement-breakpoint
UPDATE `waste_record` SET `search_key` = trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(`search_key`), char(1611), ''), char(1612), ''), char(1613), ''), char(1614), ''), char(1615), ''), char(1616), ''), char(1617), ''), char(1618), ''), char(1648), ''), char(1600), ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'), 'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'), '٠', '0'), '۰', '0'), '١', '1'), '۱', '1'), '٢', '2'), '۲', '2'), '٣', '3'), '۳', '3'), '٤', '4'), '۴', '4'), '٥', '5'), '۵', '5'), '٦', '6'), '۶', '6'), '٧', '7'), '۷', '7'), '٨', '8'), '۸', '8'), '٩', '9'), '۹', '9'), char(9), ' '), char(10), ' '), char(13), ' '), char(160), ' '), ' ', char(1, 2)), char(2, 1), ''), char(1, 2), ' ')) WHERE `search_key` GLOB '*[٠-٩۰-۹]*';
--> statement-breakpoint
CREATE TRIGGER `waste_record_voided` BEFORE UPDATE ON `waste_record`
  WHEN OLD.`voided_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'waste record is voided');
END;
