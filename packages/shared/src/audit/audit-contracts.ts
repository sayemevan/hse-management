import { z } from 'zod';

import { AUDIT_GROUPS, type AuditGroup } from './audit-registry';

export const AUDIT_LIMITS = {
  /** O-371, T-182: at most this many days at a time. */
  periodDays: 92,
  defaultDays: 7,
  pageSize: 50,
} as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalidDate');
const common = {
  from: isoDate.optional(),
  to: isoDate.optional(),
  person: z.uuid().optional(),
  group: z.enum(AUDIT_GROUPS).optional(),
  action: z.string().max(80).optional(),
  outcome: z.enum(['success', 'failure']).optional(),
  /** All entries of one record: `{type}:{id}` (PLT-47 FR-4). */
  entity: z
    .string()
    .regex(/^[a-z0-9_.]{1,60}:[A-Za-z0-9_-]{1,80}$/, 'invalidEntity')
    .optional(),
  before: z.string().max(100).optional(),
};

export const auditLogQuerySchema = z.object({ ...common, project: z.uuid().optional() });
export type AuditLogQuery = z.output<typeof auditLogQuerySchema>;

export const platformAuditLogQuerySchema = z.object({ ...common, company: z.uuid().optional() });
export type PlatformAuditLogQuery = z.output<typeof platformAuditLogQuerySchema>;

export interface AuditEntryDto {
  id: string;
  at: number;
  /** `null` name = somebody of another company or the platform; no actor at all = the system. */
  actor: { id: string; name: string | null; former: boolean } | null;
  action: string;
  group: AuditGroup | null;
  outcome: 'success' | 'failure';
  /** `label` and `route` only when the reader may see the record now. */
  record: { type: string; id: string; label: string | null; route: string | null } | null;
  project: { id: string; code: string } | null;
  /** Only on the platform's page. */
  company: { id: string; name: string } | null;
}

export type AuditValue = string | number | boolean | null | string[];

export interface AuditValueRowDto {
  key: string;
  before: AuditValue;
  after: AuditValue;
  /** The value isn't sent: only that this field was written. */
  masked: boolean;
}

export interface AuditEntryDetailDto extends AuditEntryDto {
  /** "Details hidden". No value, and no field name, is sent then. */
  hidden: boolean;
  values: AuditValueRowDto[];
  /** The entry was longer than 32 KB and is stored cut (PLT-01). */
  truncated: boolean;
  /** The stored beginning of values cut at 32 KB; only for `open` actions. */
  cut: string | null;
  /** Only for holders of `users.view` (FR-8). */
  device: { ipAddress: string | null; label: string; browser: string } | null;
}

export interface AuditLogPageDto {
  items: AuditEntryDto[];
  nextBefore: string | null;
  /** The period that was read, as calendar dates. */
  from: string;
  to: string;
}
