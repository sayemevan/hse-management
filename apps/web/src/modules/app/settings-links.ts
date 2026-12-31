import {
  Building2,
  ClipboardList,
  CreditCard,
  Files,
  Flame,
  Grid3x3,
  History,
  ListChecks,
  MessagesSquare,
  Recycle,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  SlidersHorizontal,
  Truck,
  Users,
} from 'lucide-react';

export const SETTINGS_GROUPS = ['people', 'company', 'modules', 'control'] as const;

/**
 * US-085: every settings page with the right it needs, for the home screen and `/settings`.
 * `label` is a name in the `home` texts and one in `settingsPage.about`. The API checks again.
 */
export const SETTINGS_LINKS = [
  { group: 'people', permission: 'users.view', href: '/settings/users', label: 'users', Icon: Users },
  { group: 'people', permission: 'roles.view', href: '/settings/roles', label: 'roles', Icon: ShieldCheck },
  { group: 'people', permission: 'workforce.lists.manage', href: '/settings/workforce-lists', label: 'workforceLists', Icon: ListChecks },
  { group: 'company', permission: 'company.edit', href: '/settings/company', label: 'companyProfile', Icon: Building2 },
  { group: 'company', permission: 'company.settings.edit', href: '/settings/preferences', label: 'preferences', Icon: SlidersHorizontal },
  { group: 'company', permission: 'subscription.view', href: '/settings/subscription', label: 'subscription', Icon: CreditCard },
  { group: 'modules', permission: 'inspections.templates.manage', href: '/settings/inspection-templates', label: 'inspectionTemplates', Icon: ClipboardList },
  { group: 'modules', permission: 'safety_events.settings.manage', href: '/settings/safety-events', label: 'safetySettings', Icon: ShieldAlert },
  { group: 'modules', permission: 'risk.matrix.manage', href: '/settings/risk-matrix', label: 'riskMatrix', Icon: Grid3x3 },
  { group: 'modules', permission: 'risk_assessments.settings.manage', href: '/settings/risk-assessments', label: 'hazardTypes', Icon: ListChecks },
  { group: 'modules', permission: 'permits.settings.manage', href: '/settings/permits', label: 'permitTemplates', Icon: Flame },
  { group: 'modules', permission: 'toolbox_talks.settings.manage', href: '/settings/toolbox-talks', label: 'toolboxTopics', Icon: MessagesSquare },
  { group: 'modules', permission: 'ppe.settings.manage', href: '/settings/ppe', label: 'ppeCatalogue', Icon: Shirt },
  { group: 'modules', permission: 'equipment.settings.manage', href: '/settings/equipment', label: 'equipmentCategories', Icon: Truck },
  { group: 'modules', permission: 'environment.settings.manage', href: '/settings/environment', label: 'wasteTypes', Icon: Recycle },
  { group: 'modules', permission: 'documents.settings.manage', href: '/settings/documents', label: 'documentCategories', Icon: Files },
  { group: 'control', permission: 'audit.view', href: '/settings/audit-log', label: 'auditLog', Icon: History },
] as const;
