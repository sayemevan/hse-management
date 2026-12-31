import type { Language } from '@hse/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import { normalizedColumn, searchCondition } from '../../platform/search';
import { company, type CompanyRow, type CompanyStatus, isOperating } from './company.schema';

export interface NewCompany {
  id: string;
  name: string;
  slug: string;
  countryCode: string;
  city: string;
  timeZone: string;
  defaultLanguage: Language;
  contactEmail: string;
  contactPhone: string;
  createdBy: string;
}

export interface CompanyProfileUpdate {
  name?: string;
  registrationNumber?: string | null;
  countryCode?: string;
  city?: string;
  address?: string | null;
  timeZone?: string;
  defaultLanguage?: Language;
  contactEmail?: string;
  contactPhone?: string;
}

/** The only code that reads or writes the `company` table. */
export class CompanyRepository {
  constructor(private readonly db: Database) {}

  async findBySlug(slug: string): Promise<CompanyRow | undefined> {
    return this.db.select().from(company).where(eq(company.slug, slug)).get();
  }

  async findById(id: string): Promise<CompanyRow | undefined> {
    return this.db.select().from(company).where(eq(company.id, id)).get();
  }

  /** Profile fields an administrator may change (US-012). Never slug or status (O-29). */
  update(id: string, fields: CompanyProfileUpdate, actorId: string, now: number): Statement {
    return this.db
      .update(company)
      .set({ ...fields, updatedAt: new Date(now), updatedBy: actorId })
      .where(eq(company.id, id));
  }

  /** Points the company at a new logo file, or none (US-014). */
  setLogo(id: string, fileId: string | null, actorId: string, now: number): Statement {
    return this.db
      .update(company)
      .set({ logoFileId: fileId, updatedAt: new Date(now), updatedBy: actorId })
      .where(eq(company.id, id));
  }

  /**
   * Keeps the company status in step with its subscription (T-23): `read_only` or `active`.
   * Never touches a suspended or not-yet-approved company (PLT-10 FR-5).
   */
  setAccessStatus(
    id: string,
    status: 'active' | 'read_only',
    actorId: string | null,
    now: number,
  ): Statement {
    return this.db
      .update(company)
      .set({ status, updatedAt: new Date(now), updatedBy: actorId })
      .where(and(eq(company.id, id), inArray(company.status, ['active', 'read_only'])));
  }

  async findManyByIds(ids: readonly string[]): Promise<CompanyRow[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(company)
      .where(inArray(company.id, [...ids]))
      .all();
  }

  /**
   * T-179: the companies in operation among `ids`. Jobs that remind or email use this one, so a
   * suspended company hears nothing. Jobs that keep records true don't ask.
   */
  async findOperatingByIds(ids: readonly string[]): Promise<CompanyRow[]> {
    return (await this.findManyByIds(ids)).filter(({ status }) => isOperating(status));
  }

  /** T-179, for one message: a suspended company gets no email. */
  async mayBeContacted(id: string): Promise<boolean> {
    return (await this.findById(id))?.status !== 'suspended';
  }

  /** US-117: the platform's Companies list, by name or address. */
  search(text: string | undefined, status: CompanyStatus | undefined): Promise<CompanyRow[]> {
    return this.db
      .select()
      .from(company)
      .where(
        and(
          status ? eq(company.status, status) : undefined,
          searchCondition(normalizedColumn(sql`${company.name} || ' ' || ${company.slug}`), text),
        ),
      )
      .all();
  }

  create(input: NewCompany): Statement {
    return this.db.insert(company).values({
      ...input,
      status: 'active',
      updatedBy: input.createdBy,
    });
  }
}
