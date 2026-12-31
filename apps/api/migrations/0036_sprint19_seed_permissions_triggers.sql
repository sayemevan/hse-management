-- Sprint 19, Part 1 (approved D-87, D-88: O-386). Three company permissions, listed after
-- projects.reports.create, and five platform permissions at the end; the present platform
-- permissions move down three places so `sort_order` follows PERMISSIONS in the shared package.
UPDATE `permission` SET `sort_order` = `sort_order` + 3 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('users.status.change', 'users', 'company', 1, 90),
  ('users.access.reset', 'users', 'company', 1, 91),
  ('audit.view', 'audit', 'company', 1, 92),
  ('platform.companies.view', 'platform', 'platform', 0, 98),
  ('platform.companies.suspend', 'platform', 'platform', 0, 99),
  ('platform.trials.extend', 'platform', 'platform', 0, 100),
  ('platform.plans.edit', 'platform', 'platform', 0, 101),
  ('platform.audit.view', 'platform', 'platform', 0, 102);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'users.status.change'),
  ('company_administrator', 'users.access.reset'),
  ('company_administrator', 'audit.view'),
  ('hse_director', 'audit.view'),
  ('auditor', 'audit.view'),
  ('system_owner', 'platform.companies.view'),
  ('system_owner', 'platform.companies.suspend'),
  ('system_owner', 'platform.trials.extend'),
  ('system_owner', 'platform.plans.edit'),
  ('system_owner', 'platform.audit.view');
--> statement-breakpoint
-- US-116: an extension is never changed or deleted.
CREATE TRIGGER `subscription_extension_no_update`
BEFORE UPDATE ON `subscription_extension`
BEGIN
  SELECT RAISE(ABORT, 'subscription_extension is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `subscription_extension_no_delete`
BEFORE DELETE ON `subscription_extension`
BEGIN
  SELECT RAISE(ABORT, 'subscription_extension is append-only');
END;
--> statement-breakpoint
-- US-117: only the "lifted" columns are filled, once.
CREATE TRIGGER `company_suspension_lift_once`
BEFORE UPDATE ON `company_suspension`
WHEN OLD.`lifted_at` IS NOT NULL
  OR NEW.`lifted_at` IS NULL
  OR NEW.`id` IS NOT OLD.`id`
  OR NEW.`company_id` IS NOT OLD.`company_id`
  OR NEW.`reason` IS NOT OLD.`reason`
  OR NEW.`reason_sent` IS NOT OLD.`reason_sent`
  OR NEW.`suspended_at` IS NOT OLD.`suspended_at`
  OR NEW.`suspended_by` IS NOT OLD.`suspended_by`
BEGIN
  SELECT RAISE(ABORT, 'company_suspension can only be lifted, once');
END;
--> statement-breakpoint
CREATE TRIGGER `company_suspension_no_delete`
BEFORE DELETE ON `company_suspension`
BEGIN
  SELECT RAISE(ABORT, 'company_suspension is never deleted');
END;
