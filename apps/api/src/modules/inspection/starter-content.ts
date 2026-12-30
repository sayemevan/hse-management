import { type EquipmentTemplateSeed, generateId, type TemplateContent } from '@hse/shared';

/** O-271: a starter template as template content; a failed item always needs a photo. */
export function checklistContent(seed: EquipmentTemplateSeed): TemplateContent {
  return {
    description: null,
    results: ['pass', 'fail', 'not_applicable'],
    scoring: { method: 'pass_fail', passMark: null },
    needsApproval: seed.needsApproval,
    areaRequired: false,
    sections: [
      {
        key: generateId(),
        title: { en: seed.sectionEn, ar: seed.sectionAr },
        items: seed.items.map(([en, ar, critical]) => ({
          key: generateId(),
          question: { en, ar },
          expected: null,
          guidance: null,
          weight: 1,
          critical,
          defaultPriority: critical ? 'high' : 'medium',
          photoOnFail: true,
          photoAlways: false,
        })),
      },
    ],
  };
}
