-- Sprint 15 (approved D-74, D-75). Six permissions (O-281), listed after projects.ppe.stock. The
-- platform permissions move down six places so `sort_order` follows PERMISSIONS in the shared
-- package. Then: equipment history is never deleted and its facts never change (T-136, Doc 25
-- "complete inspection history"), and the record an inspection is about never changes (T-129).
UPDATE `permission` SET `sort_order` = `sort_order` + 6 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('equipment.settings.manage', 'equipment', 'company', 1, 65),
  ('equipment.manage', 'equipment', 'company', 1, 66),
  ('projects.equipment.view', 'projects', 'project', 1, 67),
  ('projects.equipment.report', 'projects', 'project', 1, 68),
  ('projects.equipment.manage', 'projects', 'project', 1, 69),
  ('projects.equipment.release', 'projects', 'project', 1, 70);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'equipment.settings.manage'),
  ('hse_director', 'equipment.settings.manage'),
  ('hse_manager', 'equipment.settings.manage'),
  ('company_administrator', 'equipment.manage'),
  ('hse_director', 'equipment.manage'),
  ('hse_manager', 'equipment.manage'),
  ('company_administrator', 'projects.equipment.view'),
  ('hse_director', 'projects.equipment.view'),
  ('hse_manager', 'projects.equipment.view'),
  ('project_manager', 'projects.equipment.view'),
  ('safety_officer', 'projects.equipment.view'),
  ('site_engineer', 'projects.equipment.view'),
  ('supervisor', 'projects.equipment.view'),
  ('foreman', 'projects.equipment.view'),
  ('inspector', 'projects.equipment.view'),
  ('worker', 'projects.equipment.view'),
  ('client', 'projects.equipment.view'),
  ('consultant', 'projects.equipment.view'),
  ('auditor', 'projects.equipment.view'),
  ('company_administrator', 'projects.equipment.report'),
  ('hse_director', 'projects.equipment.report'),
  ('hse_manager', 'projects.equipment.report'),
  ('project_manager', 'projects.equipment.report'),
  ('safety_officer', 'projects.equipment.report'),
  ('site_engineer', 'projects.equipment.report'),
  ('supervisor', 'projects.equipment.report'),
  ('foreman', 'projects.equipment.report'),
  ('inspector', 'projects.equipment.report'),
  ('worker', 'projects.equipment.report'),
  ('company_administrator', 'projects.equipment.manage'),
  ('hse_director', 'projects.equipment.manage'),
  ('hse_manager', 'projects.equipment.manage'),
  ('project_manager', 'projects.equipment.manage'),
  ('safety_officer', 'projects.equipment.manage'),
  ('company_administrator', 'projects.equipment.release'),
  ('hse_director', 'projects.equipment.release'),
  ('hse_manager', 'projects.equipment.release'),
  ('project_manager', 'projects.equipment.release'),
  ('safety_officer', 'projects.equipment.release');
--> statement-breakpoint
CREATE TRIGGER `equipment_no_delete` BEFORE DELETE ON `equipment`
BEGIN
  SELECT RAISE(ABORT, 'equipment history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_assignment_no_delete` BEFORE DELETE ON `equipment_assignment`
BEGIN
  SELECT RAISE(ABORT, 'equipment history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_certificate_no_delete` BEFORE DELETE ON `equipment_certificate`
BEGIN
  SELECT RAISE(ABORT, 'equipment history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_maintenance_no_delete` BEFORE DELETE ON `equipment_maintenance`
BEGIN
  SELECT RAISE(ABORT, 'equipment history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_hold_no_delete` BEFORE DELETE ON `equipment_hold`
BEGIN
  SELECT RAISE(ABORT, 'equipment history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_schedule_no_delete` BEFORE DELETE ON `equipment_schedule`
BEGIN
  SELECT RAISE(ABORT, 'equipment history is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_file_no_delete` BEFORE DELETE ON `equipment_file`
  WHEN OLD.`owner_kind` <> 'equipment'
BEGIN
  SELECT RAISE(ABORT, 'equipment evidence files are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_company` BEFORE UPDATE ON `equipment`
  WHEN NEW.`company_id` IS NOT OLD.`company_id`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`created_by` IS NOT OLD.`created_by`
BEGIN
  SELECT RAISE(ABORT, 'equipment belongs to one company');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_assignment_identity` BEFORE UPDATE ON `equipment_assignment`
  WHEN NEW.`equipment_id` IS NOT OLD.`equipment_id`
    OR NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`from_on` IS NOT OLD.`from_on`
BEGIN
  SELECT RAISE(ABORT, 'an assignment keeps its equipment and project');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_hold_facts` BEFORE UPDATE ON `equipment_hold`
  WHEN NEW.`equipment_id` IS NOT OLD.`equipment_id`
    OR NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`kind` IS NOT OLD.`kind`
    OR NEW.`inspection_id` IS NOT OLD.`inspection_id`
    OR NEW.`description` IS NOT OLD.`description`
    OR NEW.`opened_at` IS NOT OLD.`opened_at`
    OR NEW.`opened_by` IS NOT OLD.`opened_by`
BEGIN
  SELECT RAISE(ABORT, 'hold facts never change');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_hold_closed` BEFORE UPDATE ON `equipment_hold`
  WHEN OLD.`closed_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'closed holds are read-only');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_maintenance_facts` BEFORE UPDATE ON `equipment_maintenance`
  WHEN OLD.`voided_at` IS NOT NULL
    OR NEW.`equipment_id` IS NOT OLD.`equipment_id`
    OR NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`kind` IS NOT OLD.`kind`
    OR NEW.`done_on` IS NOT OLD.`done_on`
    OR NEW.`description` IS NOT OLD.`description`
    OR NEW.`done_by` IS NOT OLD.`done_by`
    OR NEW.`reference` IS NOT OLD.`reference`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`created_by` IS NOT OLD.`created_by`
BEGIN
  SELECT RAISE(ABORT, 'maintenance records can only be voided');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_certificate_facts` BEFORE UPDATE ON `equipment_certificate`
  WHEN OLD.`voided_at` IS NOT NULL
    OR OLD.`replaced_at` IS NOT NULL
    OR NEW.`equipment_id` IS NOT OLD.`equipment_id`
    OR NEW.`type` IS NOT OLD.`type`
    OR NEW.`type_name` IS NOT OLD.`type_name`
    OR NEW.`number` IS NOT OLD.`number`
    OR NEW.`issuer` IS NOT OLD.`issuer`
    OR NEW.`issued_on` IS NOT OLD.`issued_on`
    OR NEW.`expires_on` IS NOT OLD.`expires_on`
    OR NEW.`replaces_id` IS NOT OLD.`replaces_id`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`created_by` IS NOT OLD.`created_by`
BEGIN
  SELECT RAISE(ABORT, 'certificate facts never change');
END;
--> statement-breakpoint
CREATE TRIGGER `inspection_subject_fixed` BEFORE UPDATE ON `inspection`
  WHEN NEW.`subject_module` IS NOT OLD.`subject_module`
    OR NEW.`subject_id` IS NOT OLD.`subject_id`
    OR NEW.`subject_label` IS NOT OLD.`subject_label`
BEGIN
  SELECT RAISE(ABORT, 'the inspected record never changes');
END;
