-- Sprint 12 (approved D-65, D-66). Five risk assessment permissions (O-196), listed after
-- projects.safety_events.sensitive.view. The platform permissions move down five places so
-- `sort_order` follows PERMISSIONS in the shared package. Then: assessments are never deleted,
-- and Approved and Superseded revisions never change their content (T-95, Doc 23).
UPDATE `permission` SET `sort_order` = `sort_order` + 5 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('risk_assessments.settings.manage', 'risk_assessments', 'company', 1, 46),
  ('projects.risk_assessments.view', 'projects', 'project', 1, 47),
  ('projects.risk_assessments.prepare', 'projects', 'project', 1, 48),
  ('projects.risk_assessments.approve', 'projects', 'project', 1, 49),
  ('projects.risk_assessments.manage', 'projects', 'project', 1, 50);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'risk_assessments.settings.manage'),
  ('hse_director', 'risk_assessments.settings.manage'),
  ('hse_manager', 'risk_assessments.settings.manage'),
  ('company_administrator', 'projects.risk_assessments.view'),
  ('hse_director', 'projects.risk_assessments.view'),
  ('hse_manager', 'projects.risk_assessments.view'),
  ('project_manager', 'projects.risk_assessments.view'),
  ('safety_officer', 'projects.risk_assessments.view'),
  ('site_engineer', 'projects.risk_assessments.view'),
  ('supervisor', 'projects.risk_assessments.view'),
  ('foreman', 'projects.risk_assessments.view'),
  ('inspector', 'projects.risk_assessments.view'),
  ('worker', 'projects.risk_assessments.view'),
  ('client', 'projects.risk_assessments.view'),
  ('consultant', 'projects.risk_assessments.view'),
  ('auditor', 'projects.risk_assessments.view'),
  ('company_administrator', 'projects.risk_assessments.prepare'),
  ('hse_director', 'projects.risk_assessments.prepare'),
  ('hse_manager', 'projects.risk_assessments.prepare'),
  ('project_manager', 'projects.risk_assessments.prepare'),
  ('safety_officer', 'projects.risk_assessments.prepare'),
  ('site_engineer', 'projects.risk_assessments.prepare'),
  ('supervisor', 'projects.risk_assessments.prepare'),
  ('foreman', 'projects.risk_assessments.prepare'),
  ('company_administrator', 'projects.risk_assessments.approve'),
  ('hse_director', 'projects.risk_assessments.approve'),
  ('hse_manager', 'projects.risk_assessments.approve'),
  ('project_manager', 'projects.risk_assessments.approve'),
  ('company_administrator', 'projects.risk_assessments.manage'),
  ('hse_director', 'projects.risk_assessments.manage'),
  ('hse_manager', 'projects.risk_assessments.manage'),
  ('project_manager', 'projects.risk_assessments.manage'),
  ('safety_officer', 'projects.risk_assessments.manage');
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_no_delete` BEFORE DELETE ON `risk_assessment`
BEGIN
  SELECT RAISE(ABORT, 'risk assessments are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_approved_content` BEFORE UPDATE OF
  `project_id`, `series_id`, `number`, `revision`, `kind`, `title`, `scope`, `references_text`,
  `area_id`, `location_id`, `work_zone_id`, `work_start_on`, `work_end_on`, `owner_id`,
  `matrix_version`, `highest_initial`, `highest_residual`, `change_note`, `approved_at`,
  `approved_by`, `approval_note`
  ON `risk_assessment`
  WHEN OLD.`status` IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_member_locked_insert` BEFORE INSERT ON `risk_assessment_member`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = NEW.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_member_locked_update` BEFORE UPDATE ON `risk_assessment_member`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_member_locked_delete` BEFORE DELETE ON `risk_assessment_member`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_step_locked_insert` BEFORE INSERT ON `risk_assessment_step`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = NEW.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_step_locked_update` BEFORE UPDATE ON `risk_assessment_step`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_step_locked_delete` BEFORE DELETE ON `risk_assessment_step`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_hazard_locked_insert` BEFORE INSERT ON `risk_assessment_hazard`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = NEW.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_hazard_locked_update` BEFORE UPDATE ON `risk_assessment_hazard`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_hazard_locked_delete` BEFORE DELETE ON `risk_assessment_hazard`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_control_locked_insert` BEFORE INSERT ON `risk_assessment_control`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = NEW.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_control_locked_update` BEFORE UPDATE ON `risk_assessment_control`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_control_locked_delete` BEFORE DELETE ON `risk_assessment_control`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_file_locked_insert` BEFORE INSERT ON `risk_assessment_file`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = NEW.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_file_locked_update` BEFORE UPDATE ON `risk_assessment_file`
  WHEN (SELECT `status` FROM `risk_assessment` WHERE `id` = OLD.`assessment_id`) IN ('approved', 'superseded')
BEGIN
  SELECT RAISE(ABORT, 'approved risk assessments are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_assessment_file_no_delete` BEFORE DELETE ON `risk_assessment_file`
BEGIN
  SELECT RAISE(ABORT, 'risk assessment files are never deleted');
END;
