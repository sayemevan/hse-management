import type { InspectionVerdict } from '@hse/shared';

import type { TenantCompany } from '../../core/context/tenant';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import type { InspectionProject } from './inspection-context';
import type { InspectionRow } from './inspection.schema';

/** What a subject module says about one of its records (T-129). */
export interface InspectionSubjectRecord {
  /** Kept as a snapshot on the inspection, e.g. "CR-07 · Mobile crane 50 t". */
  label: string;
}

export interface InspectableInput {
  db: Database;
  tenant: Pick<TenantCompany, 'id' | 'timeZone'>;
  subjectId: string;
  project: InspectionProject;
  /** The project permissions of the person planning or starting the inspection. */
  granted: ReadonlySet<string>;
  now: number;
  /** When it was started on the device; `now` for an online request. */
  capturedAt: number;
  offline: boolean;
}

export type InspectionMove = 'submit' | 'approve' | 'close' | 'withdraw' | 'return' | 'cancel';

/** T-130: one batch of an inspection: `after` is the final state, `moves` how it got there. */
export interface InspectionChange {
  db: Database;
  meta: RequestMeta;
  companyId: string;
  now: number;
  actorUserId: string;
  project: InspectionProject;
  before: InspectionRow;
  after: InspectionRow;
  moves: readonly InspectionMove[];
  verdict: InspectionVerdict | null;
}

/**
 * PLT-39 (T-129): a module whose records can be inspected. Registered once at start-up; the
 * inspection module only calls these functions and never imports a subject module.
 */
export interface InspectionSubject {
  readonly module: string;
  /** Null when the company has no such record. */
  describe(db: Database, companyId: string, subjectId: string): Promise<InspectionSubjectRecord | null>;
  /** Throws when this record can't be inspected on this project now. */
  assertInspectable(input: InspectableInput): Promise<void>;
  /** The record's page for a reader on this project, or null when they can't open it. */
  href(input: {
    db: Database;
    tenant: Pick<TenantCompany, 'id' | 'timeZone'>;
    subjectId: string;
    projectId: string;
    granted: ReadonlySet<string>;
    now: number;
  }): Promise<string | null>;
  /** Called once per batch; the statements are committed with the inspection's own. */
  onInspectionChanged(change: InspectionChange): Promise<Statement[]>;
}

const subjects = new Map<string, InspectionSubject>();

export function registerInspectionSubject(subject: InspectionSubject): void {
  subjects.set(subject.module, subject);
}

export function inspectionSubject(module: string): InspectionSubject | undefined {
  return subjects.get(module);
}

/** The subject module's statements for one batch; none for an inspection without a subject. */
export async function subjectStatements(change: InspectionChange): Promise<Statement[]> {
  const { subjectModule } = change.before;
  if (!subjectModule || change.moves.length === 0) return [];
  return (await subjects.get(subjectModule)?.onInspectionChanged(change)) ?? [];
}
