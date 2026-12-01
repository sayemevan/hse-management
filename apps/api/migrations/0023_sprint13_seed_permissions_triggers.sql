-- Sprint 13 (approved D-68, D-69). Six permit permissions (O-222), listed after
-- projects.risk_assessments.manage. The platform permissions move down six places so
-- `sort_order` follows PERMISSIONS in the shared package. Then: permits are never deleted, a
-- Closed permit never changes, published template versions never change (T-104, Doc 12 §16).
UPDATE `permission` SET `sort_order` = `sort_order` + 6 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('permits.settings.manage', 'permits', 'company', 1, 51),
  ('projects.permits.view', 'projects', 'project', 1, 52),
  ('projects.permits.request', 'projects', 'project', 1, 53),
  ('projects.permits.approve', 'projects', 'project', 1, 54),
  ('projects.permits.control', 'projects', 'project', 1, 55),
  ('projects.permits.manage', 'projects', 'project', 1, 56);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'permits.settings.manage'),
  ('hse_director', 'permits.settings.manage'),
  ('hse_manager', 'permits.settings.manage'),
  ('company_administrator', 'projects.permits.view'),
  ('hse_director', 'projects.permits.view'),
  ('hse_manager', 'projects.permits.view'),
  ('project_manager', 'projects.permits.view'),
  ('safety_officer', 'projects.permits.view'),
  ('site_engineer', 'projects.permits.view'),
  ('supervisor', 'projects.permits.view'),
  ('foreman', 'projects.permits.view'),
  ('inspector', 'projects.permits.view'),
  ('worker', 'projects.permits.view'),
  ('client', 'projects.permits.view'),
  ('consultant', 'projects.permits.view'),
  ('auditor', 'projects.permits.view'),
  ('company_administrator', 'projects.permits.request'),
  ('hse_director', 'projects.permits.request'),
  ('hse_manager', 'projects.permits.request'),
  ('project_manager', 'projects.permits.request'),
  ('safety_officer', 'projects.permits.request'),
  ('site_engineer', 'projects.permits.request'),
  ('supervisor', 'projects.permits.request'),
  ('foreman', 'projects.permits.request'),
  ('company_administrator', 'projects.permits.approve'),
  ('hse_director', 'projects.permits.approve'),
  ('hse_manager', 'projects.permits.approve'),
  ('project_manager', 'projects.permits.approve'),
  ('safety_officer', 'projects.permits.approve'),
  ('supervisor', 'projects.permits.approve'),
  ('client', 'projects.permits.approve'),
  ('company_administrator', 'projects.permits.control'),
  ('hse_director', 'projects.permits.control'),
  ('hse_manager', 'projects.permits.control'),
  ('project_manager', 'projects.permits.control'),
  ('safety_officer', 'projects.permits.control'),
  ('supervisor', 'projects.permits.control'),
  ('company_administrator', 'projects.permits.manage'),
  ('hse_director', 'projects.permits.manage'),
  ('hse_manager', 'projects.permits.manage'),
  ('project_manager', 'projects.permits.manage'),
  ('safety_officer', 'projects.permits.manage');
--> statement-breakpoint
CREATE TRIGGER `permit_no_delete` BEFORE DELETE ON `permit`
BEGIN
  SELECT RAISE(ABORT, 'permits are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_closed_read_only` BEFORE UPDATE ON `permit`
  WHEN OLD.`status` = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_crew_closed_insert` BEFORE INSERT ON `permit_crew`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_crew_closed_update` BEFORE UPDATE ON `permit_crew`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_crew_closed_delete` BEFORE DELETE ON `permit_crew`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_risk_assessment_closed_insert` BEFORE INSERT ON `permit_risk_assessment`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_risk_assessment_closed_update` BEFORE UPDATE ON `permit_risk_assessment`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_risk_assessment_closed_delete` BEFORE DELETE ON `permit_risk_assessment`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_approval_closed_insert` BEFORE INSERT ON `permit_approval`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_approval_closed_update` BEFORE UPDATE ON `permit_approval`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_approval_closed_delete` BEFORE DELETE ON `permit_approval`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_check_closed_insert` BEFORE INSERT ON `permit_check`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_check_closed_update` BEFORE UPDATE ON `permit_check`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_check_closed_delete` BEFORE DELETE ON `permit_check`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_extension_closed_insert` BEFORE INSERT ON `permit_extension`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_extension_closed_update` BEFORE UPDATE ON `permit_extension`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_extension_closed_delete` BEFORE DELETE ON `permit_extension`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_suspension_closed_insert` BEFORE INSERT ON `permit_suspension`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_suspension_closed_update` BEFORE UPDATE ON `permit_suspension`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_suspension_closed_delete` BEFORE DELETE ON `permit_suspension`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_file_closed_insert` BEFORE INSERT ON `permit_file`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = NEW.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_file_closed_update` BEFORE UPDATE ON `permit_file`
  WHEN (SELECT `status` FROM `permit` WHERE `id` = OLD.`permit_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed permits are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_file_no_delete` BEFORE DELETE ON `permit_file`
BEGIN
  SELECT RAISE(ABORT, 'permit files are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_template_version_locked` BEFORE UPDATE OF `content`, `version_no`, `template_id` ON `permit_template_version`
  WHEN OLD.`state` <> 'draft'
BEGIN
  SELECT RAISE(ABORT, 'published permit template versions are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `permit_template_version_no_delete` BEFORE DELETE ON `permit_template_version`
  WHEN OLD.`state` <> 'draft'
BEGIN
  SELECT RAISE(ABORT, 'published permit template versions are read-only');
END;
