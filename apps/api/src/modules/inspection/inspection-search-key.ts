import { normalizeSearchText } from '@hse/shared';

import type { InspectionTemplateRow } from './inspection.schema';

/** T-159: what a search for the inspection looks through. */
export function inspectionSearchKey(
  template: Pick<InspectionTemplateRow, 'nameEn' | 'nameAr'>,
  subjectLabel: string | null,
): string {
  return normalizeSearchText(
    [template.nameEn, template.nameAr, subjectLabel].filter(Boolean).join(' '),
  );
}
