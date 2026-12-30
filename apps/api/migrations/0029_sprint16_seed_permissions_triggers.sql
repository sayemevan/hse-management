-- Sprint 16 (approved D-77, D-78). Nine permissions (O-304, O-306), listed after
-- projects.equipment.release; the platform permissions move down nine places so `sort_order`
-- follows PERMISSIONS in the shared package. Then: existing environmental types, events, actions
-- and equipment categories are marked (T-140, T-143, T-146), and environmental and emergency
-- history is never deleted or rewritten (T-150, Doc 27 rule 4, Doc 28 rule 4).
UPDATE `permission` SET `sort_order` = `sort_order` + 9 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('environment.settings.manage', 'environment', 'company', 1, 71),
  ('projects.waste.view', 'projects', 'project', 1, 72),
  ('projects.waste.record', 'projects', 'project', 1, 73),
  ('projects.waste.manage', 'projects', 'project', 1, 74),
  ('projects.emergency.view', 'projects', 'project', 1, 75),
  ('projects.emergency.responses.view', 'projects', 'project', 1, 76),
  ('projects.emergency.record', 'projects', 'project', 1, 77),
  ('projects.emergency.manage', 'projects', 'project', 1, 78),
  ('projects.emergency.approve', 'projects', 'project', 1, 79);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'environment.settings.manage'),
  ('hse_director', 'environment.settings.manage'),
  ('hse_manager', 'environment.settings.manage'),
  ('company_administrator', 'projects.waste.view'),
  ('hse_director', 'projects.waste.view'),
  ('hse_manager', 'projects.waste.view'),
  ('project_manager', 'projects.waste.view'),
  ('safety_officer', 'projects.waste.view'),
  ('site_engineer', 'projects.waste.view'),
  ('supervisor', 'projects.waste.view'),
  ('foreman', 'projects.waste.view'),
  ('inspector', 'projects.waste.view'),
  ('client', 'projects.waste.view'),
  ('consultant', 'projects.waste.view'),
  ('auditor', 'projects.waste.view'),
  ('company_administrator', 'projects.waste.record'),
  ('hse_director', 'projects.waste.record'),
  ('hse_manager', 'projects.waste.record'),
  ('project_manager', 'projects.waste.record'),
  ('safety_officer', 'projects.waste.record'),
  ('site_engineer', 'projects.waste.record'),
  ('supervisor', 'projects.waste.record'),
  ('foreman', 'projects.waste.record'),
  ('company_administrator', 'projects.waste.manage'),
  ('hse_director', 'projects.waste.manage'),
  ('hse_manager', 'projects.waste.manage'),
  ('project_manager', 'projects.waste.manage'),
  ('safety_officer', 'projects.waste.manage'),
  ('company_administrator', 'projects.emergency.view'),
  ('hse_director', 'projects.emergency.view'),
  ('hse_manager', 'projects.emergency.view'),
  ('project_manager', 'projects.emergency.view'),
  ('safety_officer', 'projects.emergency.view'),
  ('site_engineer', 'projects.emergency.view'),
  ('supervisor', 'projects.emergency.view'),
  ('foreman', 'projects.emergency.view'),
  ('inspector', 'projects.emergency.view'),
  ('worker', 'projects.emergency.view'),
  ('client', 'projects.emergency.view'),
  ('consultant', 'projects.emergency.view'),
  ('auditor', 'projects.emergency.view'),
  ('company_administrator', 'projects.emergency.responses.view'),
  ('hse_director', 'projects.emergency.responses.view'),
  ('hse_manager', 'projects.emergency.responses.view'),
  ('project_manager', 'projects.emergency.responses.view'),
  ('safety_officer', 'projects.emergency.responses.view'),
  ('site_engineer', 'projects.emergency.responses.view'),
  ('supervisor', 'projects.emergency.responses.view'),
  ('foreman', 'projects.emergency.responses.view'),
  ('inspector', 'projects.emergency.responses.view'),
  ('consultant', 'projects.emergency.responses.view'),
  ('auditor', 'projects.emergency.responses.view'),
  ('company_administrator', 'projects.emergency.record'),
  ('hse_director', 'projects.emergency.record'),
  ('hse_manager', 'projects.emergency.record'),
  ('project_manager', 'projects.emergency.record'),
  ('safety_officer', 'projects.emergency.record'),
  ('site_engineer', 'projects.emergency.record'),
  ('supervisor', 'projects.emergency.record'),
  ('foreman', 'projects.emergency.record'),
  ('company_administrator', 'projects.emergency.manage'),
  ('hse_director', 'projects.emergency.manage'),
  ('hse_manager', 'projects.emergency.manage'),
  ('project_manager', 'projects.emergency.manage'),
  ('safety_officer', 'projects.emergency.manage'),
  ('company_administrator', 'projects.emergency.approve'),
  ('hse_director', 'projects.emergency.approve'),
  ('hse_manager', 'projects.emergency.approve'),
  ('project_manager', 'projects.emergency.approve');
--> statement-breakpoint
UPDATE `safety_event_type` SET `environment_kind` = 'general' WHERE `seed_key` = 'environmental';
--> statement-breakpoint
UPDATE `safety_event` SET `environment_kind` = 'general'
WHERE `type_id` IN (SELECT `id` FROM `safety_event_type` WHERE `seed_key` = 'environmental');
--> statement-breakpoint
UPDATE `action` SET `topic` = 'environment'
WHERE `source_module` = 'safety_event' AND `source_record_id` IN (
  SELECT r.`id` FROM `safety_event_recommendation` r
  JOIN `safety_event` e ON e.`id` = r.`event_id`
  WHERE e.`environment_kind` IS NOT NULL
);
--> statement-breakpoint
UPDATE `action` SET `topic` = 'environment'
WHERE `source_module` = 'inspection' AND `source_record_id` IN (
  SELECT f.`id` FROM `inspection_finding` f
  JOIN `inspection` i ON i.`id` = f.`inspection_id`
  JOIN `inspection_template` t ON t.`id` = i.`template_id`
  JOIN `inspection_category` c ON c.`id` = t.`category_id`
  WHERE c.`seed_key` = 'environmental'
);
--> statement-breakpoint
WITH RECURSIVE marked(id) AS (
  SELECT `id` FROM `action` WHERE `topic` = 'environment'
  UNION
  SELECT a.`id` FROM `action` a JOIN marked m ON a.`source_record_id` = m.id
  WHERE a.`source_module` = 'action'
)
UPDATE `action` SET `topic` = 'environment' WHERE `topic` IS NULL AND `id` IN (SELECT id FROM marked);
--> statement-breakpoint
UPDATE `equipment_category` SET `emergency` = 1 WHERE `seed_key` = 'fire_extinguisher';
--> statement-breakpoint
CREATE TRIGGER `safety_event_spill_no_delete` BEFORE DELETE ON `safety_event_spill`
BEGIN
  SELECT RAISE(ABORT, 'spill details are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `action_topic_fixed` BEFORE UPDATE OF `topic` ON `action`
  WHEN NEW.`topic` IS NOT OLD.`topic`
BEGIN
  SELECT RAISE(ABORT, 'the topic of an action never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `waste_record_no_delete` BEFORE DELETE ON `waste_record`
BEGIN
  SELECT RAISE(ABORT, 'waste records are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `waste_record_voided` BEFORE UPDATE ON `waste_record`
  WHEN OLD.`voided_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'waste record is voided');
END;
--> statement-breakpoint
CREATE TRIGGER `waste_record_identity` BEFORE UPDATE ON `waste_record`
  WHEN NEW.`company_id` IS NOT OLD.`company_id`
    OR NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`number` IS NOT OLD.`number`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`created_by` IS NOT OLD.`created_by`
BEGIN
  SELECT RAISE(ABORT, 'a waste record keeps its number and project');
END;
--> statement-breakpoint
CREATE TRIGGER `waste_record_file_no_delete` BEFORE DELETE ON `waste_record_file`
BEGIN
  SELECT RAISE(ABORT, 'waste record files are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_plan_no_delete` BEFORE DELETE ON `emergency_plan`
  WHEN OLD.`status` <> 'draft' OR OLD.`submitted_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'submitted plans are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_plan_content` BEFORE UPDATE ON `emergency_plan`
  WHEN OLD.`status` <> 'draft' AND (NEW.`project_id` IS NOT OLD.`project_id`
    OR NEW.`revision` IS NOT OLD.`revision`
    OR NEW.`language` IS NOT OLD.`language`
    OR NEW.`content` IS NOT OLD.`content`
    OR NEW.`change_note` IS NOT OLD.`change_note`
    OR NEW.`fire_interval_months` IS NOT OLD.`fire_interval_months`
    OR NEW.`evacuation_interval_months` IS NOT OLD.`evacuation_interval_months`
    OR NEW.`editor_ids` IS NOT OLD.`editor_ids`
    OR NEW.`created_at` IS NOT OLD.`created_at`
    OR NEW.`created_by` IS NOT OLD.`created_by`)
BEGIN
  SELECT RAISE(ABORT, 'plan is locked');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_plan_approved` BEFORE UPDATE ON `emergency_plan`
  WHEN OLD.`status` = 'superseded'
    OR (OLD.`status` = 'approved' AND (NEW.`status` NOT IN ('approved', 'superseded')
    OR NEW.`approved_at` IS NOT OLD.`approved_at`
    OR NEW.`approved_by` IS NOT OLD.`approved_by`
    OR NEW.`submitted_at` IS NOT OLD.`submitted_at`
    OR NEW.`submitted_by` IS NOT OLD.`submitted_by`
    OR NEW.`self_approved` IS NOT OLD.`self_approved`))
BEGIN
  SELECT RAISE(ABORT, 'plan is locked');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_drill_no_delete` BEFORE DELETE ON `emergency_drill`
BEGIN
  SELECT RAISE(ABORT, 'drills are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_drill_closed` BEFORE UPDATE ON `emergency_drill`
  WHEN OLD.`status` = 'closed' OR OLD.`cancelled_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'drill is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_drill_participant_insert` BEFORE INSERT ON `emergency_drill_participant`
  WHEN (SELECT `status` FROM `emergency_drill` WHERE `id` = NEW.`drill_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'drill is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_drill_participant_update` BEFORE UPDATE ON `emergency_drill_participant`
  WHEN (SELECT `status` FROM `emergency_drill` WHERE `id` = OLD.`drill_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'drill is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_drill_participant_delete` BEFORE DELETE ON `emergency_drill_participant`
  WHEN (SELECT `status` FROM `emergency_drill` WHERE `id` = OLD.`drill_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'drill is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_improvement_insert` BEFORE INSERT ON `emergency_improvement`
  WHEN (NEW.`owner_kind` = 'drill' AND (SELECT `status` FROM `emergency_drill` WHERE `id` = NEW.`owner_id`) = 'closed')
    OR (NEW.`owner_kind` = 'response' AND (SELECT `status` FROM `emergency_response` WHERE `id` = NEW.`owner_id`) = 'closed')
BEGIN
  SELECT RAISE(ABORT, 'emergency record is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_file_insert` BEFORE INSERT ON `emergency_file`
  WHEN (NEW.`owner_kind` = 'drill' AND (SELECT `status` FROM `emergency_drill` WHERE `id` = NEW.`owner_id`) = 'closed')
    OR (NEW.`owner_kind` = 'response' AND (SELECT `status` FROM `emergency_response` WHERE `id` = NEW.`owner_id`) = 'closed')
    OR (NEW.`owner_kind` = 'plan' AND (SELECT `status` FROM `emergency_plan` WHERE `id` = NEW.`owner_id`) <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'emergency record is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_improvement_update` BEFORE UPDATE ON `emergency_improvement`
  WHEN (OLD.`owner_kind` = 'drill' AND (SELECT `status` FROM `emergency_drill` WHERE `id` = OLD.`owner_id`) = 'closed')
    OR (OLD.`owner_kind` = 'response' AND (SELECT `status` FROM `emergency_response` WHERE `id` = OLD.`owner_id`) = 'closed')
BEGIN
  SELECT RAISE(ABORT, 'emergency record is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_file_update` BEFORE UPDATE ON `emergency_file`
  WHEN (OLD.`owner_kind` = 'drill' AND (SELECT `status` FROM `emergency_drill` WHERE `id` = OLD.`owner_id`) = 'closed')
    OR (OLD.`owner_kind` = 'response' AND (SELECT `status` FROM `emergency_response` WHERE `id` = OLD.`owner_id`) = 'closed')
    OR (OLD.`owner_kind` = 'plan' AND (SELECT `status` FROM `emergency_plan` WHERE `id` = OLD.`owner_id`) <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'emergency record is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_improvement_delete` BEFORE DELETE ON `emergency_improvement`
  WHEN (OLD.`owner_kind` = 'drill' AND (SELECT `status` FROM `emergency_drill` WHERE `id` = OLD.`owner_id`) = 'closed')
    OR (OLD.`owner_kind` = 'response' AND (SELECT `status` FROM `emergency_response` WHERE `id` = OLD.`owner_id`) = 'closed')
BEGIN
  SELECT RAISE(ABORT, 'emergency record is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_file_delete` BEFORE DELETE ON `emergency_file`
  WHEN (OLD.`owner_kind` = 'drill' AND (SELECT `status` FROM `emergency_drill` WHERE `id` = OLD.`owner_id`) = 'closed')
    OR (OLD.`owner_kind` = 'response' AND (SELECT `status` FROM `emergency_response` WHERE `id` = OLD.`owner_id`) = 'closed')
    OR (OLD.`owner_kind` = 'plan' AND (SELECT `status` FROM `emergency_plan` WHERE `id` = OLD.`owner_id`) <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'emergency record is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_response_no_delete` BEFORE DELETE ON `emergency_response`
BEGIN
  SELECT RAISE(ABORT, 'response logs are never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_response_closed` BEFORE UPDATE ON `emergency_response`
  WHEN OLD.`status` = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'response is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_response_entry_insert` BEFORE INSERT ON `emergency_response_entry`
  WHEN (SELECT `status` FROM `emergency_response` WHERE `id` = NEW.`response_id`) = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'response is closed');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_response_entry_update` BEFORE UPDATE ON `emergency_response_entry`
BEGIN
  SELECT RAISE(ABORT, 'log entries never change');
END;
--> statement-breakpoint
CREATE TRIGGER `emergency_response_entry_delete` BEFORE DELETE ON `emergency_response_entry`
BEGIN
  SELECT RAISE(ABORT, 'log entries are never deleted');
END;
