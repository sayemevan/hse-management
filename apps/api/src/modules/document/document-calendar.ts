import { documentReference } from '@hse/shared';
import { sql } from 'drizzle-orm';

import { type CalendarSource, stateAfter } from '../../platform/calendar';
import { typed } from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import { documentSearchSource } from './document-search';
import { document } from './document.schema';

/** US-118: the last day a document is valid (US-074). */
export const documentCalendarSource: CalendarSource = {
  kind: 'document_expiry',
  rows: (input) => {
    const { userId, companyId } = input.viewer;
    const visible = documentSearchSource.visible(input.viewer);
    if (!visible) return null;
    const inProject = inJson(document.projectId, input.projectIds);
    return {
      from: sql`${document}`,
      where: [
        sql`${document.companyId} = ${companyId}`,
        input.oneProject ? inProject : sql`(${document.projectId} is null or ${inProject})`,
        visible,
        input.mine
          ? sql`(exists (select 1 from document_version v
                where v.id = ${document.currentVersionId} and v.created_by = ${userId})
              or exists (select 1 from document_follower f
                where f.document_id = ${document.id} and f.user_id = ${userId}))`
          : undefined,
      ],
      on: { day: sql`${document.expiresOn}` },
      id: sql`${document.id}`,
      projectId: sql`${document.projectId}`,
      order: sql`${document.number}`,
      select: {
        number: sql`${document.number}`,
        title: sql`${document.title}`,
      },
      read: (row) => ({
        reference: (projectCode) => documentReference(projectCode || null, Number(row.number)),
        title: typed(row.title),
        state: stateAfter(row.date, input.today, 'expired'),
        path: row.projectId ? `documents/${String(row.id)}` : `/documents/${String(row.id)}`,
      }),
    };
  },
};
