import { sql } from 'drizzle-orm';

import type { SearchSource } from '../../platform/search';
import { documentReach, visibleCondition } from './document-access';
import { document } from './document.schema';

/** PLT-44: documents by title, number, description, tags and file name (T-154). */
export const documentSearchSource: SearchSource = {
  type: 'document',
  table: document,
  id: document.id,
  companyId: document.companyId,
  searchKey: document.searchKey,
  updatedAt: document.updatedAt,
  projectId: document.projectId,
  number: document.number,
  code: document.ownNumberKey,
  date: {
    column: sql`(select v.created_at from document_version v where v.id = ${document.currentVersionId})`,
    kind: 'instant',
  },
  person: sql`(select v.created_by from document_version v where v.id = ${document.currentVersionId})`,
  visible: (viewer) => {
    const reach = documentReach(viewer);
    return reach.scopes.length > 0 ? visibleCondition(reach) : null;
  },
  select: () => ({
    title: document.title,
    ownNumber: document.ownNumber,
    fileName: sql`(select v.file_name from document_version v where v.id = document.current_version_id)`,
  }),
  toResult: (row) => ({
    title: { en: row.title as string, ar: row.title as string },
    detail: [row.ownNumber, row.fileName].filter(Boolean).join(' · ') || null,
    path: row.projectId ? `documents/${String(row.id)}` : `/documents/${String(row.id)}`,
  }),
};
