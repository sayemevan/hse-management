import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  ACTION_TYPES,
  ACTIVITY_LONG_VALUE,
  EQUIPMENT_INTERVAL_UNITS,
  EQUIPMENT_OWNERSHIPS,
  INSPECTION_STATUSES,
  INSPECTION_WEATHER,
  PROJECT_STATUSES,
  RISK_ASSESSMENT_KINDS,
  SAFETY_EVENT_STATUSES,
  SAFETY_SEVERITIES,
  WASTE_TREATMENTS,
  WASTE_UNITS,
  WORKFORCE_CATEGORIES,
  WORKFORCE_STATUSES,
} from '@hse/shared';
import { describe, expect, it } from 'vitest';

import { changeValue, shownFields } from '../src/modules/projects/activity-change';

const messages = (['en', 'ar'] as const).map(
  (locale) => JSON.parse(readFileSync(join(__dirname, `../messages/${locale}.json`), 'utf8')) as object,
);
const textAt = (tree: object, path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], tree);

describe('PLT-18 "Show changes"', () => {
  it.each([
    ['project.status.changed', 'status', PROJECT_STATUSES],
    ['action.completed', 'status', ACTION_STATUSES],
    ['inspection.submitted', 'status', INSPECTION_STATUSES],
    ['safety_event.closed', 'status', SAFETY_EVENT_STATUSES],
    ['workforce.member.status_changed', 'status', WORKFORCE_STATUSES],
    ['safety_event.classified', 'severity', SAFETY_SEVERITIES],
    ['safety_event.classified', 'riskBand', SAFETY_SEVERITIES],
    ['action.updated', 'priority', ACTION_PRIORITIES],
    ['action.updated', 'type', ACTION_TYPES],
    ['risk_assessment.updated', 'kind', RISK_ASSESSMENT_KINDS],
    ['workforce.member.updated', 'category', WORKFORCE_CATEGORIES],
    ['equipment.updated', 'ownership', EQUIPMENT_OWNERSHIPS],
    ['equipment.schedule_changed', 'intervalUnit', EQUIPMENT_INTERVAL_UNITS],
    ['inspection.updated', 'weather', INSPECTION_WEATHER],
    ['waste_record.updated', 'unit', WASTE_UNITS],
    ['waste_record.updated', 'treatment', WASTE_TREATMENTS],
    ['member.changed', 'roleCode', ['worker', 'safety_officer', 'hse_manager']],
  ] as const)('%s: every %s has a text in both languages', (action, field, codes) => {
    for (const code of codes) {
      const value = changeValue(action, field, code);
      if (value.kind !== 'code') throw new Error(`${code} is shown as ${value.kind}`);
      for (const tree of messages) expect(textAt(tree, value.path), value.path).toBeTypeOf('string');
    }
  });

  it('never shows an id, a structure or a stored time as it is', () => {
    expect(changeValue('safety_event.updated', 'typeId', '5817d60a-ab7a-4212-8dad-320c6a3309c5').kind).toBe('opaque');
    expect(changeValue('safety_event.spill_updated', 'spill', { unit: 'l' }).kind).toBe('opaque');
    const at = Date.UTC(2027, 0, 1, 10);
    expect(changeValue('permit.updated', 'startsAt', at)).toEqual({ kind: 'instant', value: at });
    expect(changeValue('safety_event.updated', 'occurredAt', new Date(at).toISOString())).toEqual({ kind: 'instant', value: at });
    expect(changeValue('action.updated', 'dueOn', '2027-01-05').kind).toBe('day');
    expect(changeValue('safety_event.classified', 'investigationRequired', true).kind).toBe('boolean');
  });

  it('keeps what people wrote, and what is empty or long', () => {
    expect(changeValue('action.updated', 'title', 'Fit toe boards')).toEqual({ kind: 'text', value: 'Fit toe boards' });
    expect(changeValue('equipment.updated', 'category', 'Tower cranes').kind).toBe('text');
    expect(changeValue('action.updated', 'progressPercent', 40)).toEqual({ kind: 'text', value: '40' });
    expect(changeValue('action.updated', 'description', null).kind).toBe('empty');
    expect(changeValue('action.updated', 'description', ACTIVITY_LONG_VALUE).kind).toBe('long');
  });

  it('leaves out technical fields, and names every other field of a classification', () => {
    const fields = shownFields({
      typeId: 'a', family: 'hazard', environmentKind: null, severity: 'high', riskMatrixVersion: 1,
      riskLikelihood: 3, riskConsequence: 4, riskScore: 12, riskBand: 'high', riskBandLabel: {},
      reviewNote: 'x', investigationRequired: true, note: '',
    });
    expect(fields).toEqual([
      'typeId', 'severity', 'riskLikelihood', 'riskConsequence', 'riskScore', 'riskBand', 'reviewNote', 'investigationRequired',
    ]);
    for (const tree of messages)
      for (const field of fields) expect(textAt(tree, `timeline.fields.${field}`), field).toBeTypeOf('string');
  });
});
