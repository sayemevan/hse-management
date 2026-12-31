-- Sprint 18 (approved D-83, D-84: O-344). Three permissions, listed after
-- projects.documents.manage; the platform permissions move down three places so `sort_order`
-- follows PERMISSIONS in the shared package.
UPDATE `permission` SET `sort_order` = `sort_order` + 3 WHERE `scope_level` = 'platform';
--> statement-breakpoint
INSERT INTO `permission` (`code`, `module`, `scope_level`, `company_editable`, `sort_order`)
VALUES
  ('dashboard.company.view', 'dashboard', 'company', 1, 87),
  ('reports.workforce.create', 'reports', 'company', 1, 88),
  ('projects.reports.create', 'projects', 'project', 1, 89);
--> statement-breakpoint
INSERT INTO `role_permission` (`role_code`, `permission_code`)
VALUES
  ('company_administrator', 'dashboard.company.view'),
  ('hse_director', 'dashboard.company.view'),
  ('hse_manager', 'dashboard.company.view'),
  ('project_manager', 'dashboard.company.view'),
  ('auditor', 'dashboard.company.view'),
  ('company_administrator', 'reports.workforce.create'),
  ('hse_director', 'reports.workforce.create'),
  ('hse_manager', 'reports.workforce.create'),
  ('company_administrator', 'projects.reports.create'),
  ('hse_director', 'projects.reports.create'),
  ('hse_manager', 'projects.reports.create'),
  ('project_manager', 'projects.reports.create'),
  ('safety_officer', 'projects.reports.create'),
  ('site_engineer', 'projects.reports.create'),
  ('consultant', 'projects.reports.create'),
  ('auditor', 'projects.reports.create');
