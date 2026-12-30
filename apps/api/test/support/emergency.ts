/** Emergency management helpers shared by the Sprint 16 tests. */
import { addIsoMonths, type DrillDto, type EmergencyPlanDto, type NotificationPageDto, type ProjectContactDto, type ResponseDto } from '@hse/shared';
import { must, today, type Person, type Team } from './team';

export const MIN = 60_000;
export const DAY_MS = 86_400_000;
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);
export const at = (t: Team, rest = '') => `/projects/${t.projectId}/emergency${rest}`;
export const get = async <T>(who: Person, path: string) => must(await who.client.call<T>('GET', path));
export const post = <T>(who: Person, path: string, body: unknown = {}) =>
  who.client.call<T>('POST', path, { body });
export const patch = <T>(who: Person, path: string, body?: unknown) =>
  who.client.call<T>('PATCH', path, body === undefined ? {} : { body });
export const noticesOf = async (who: Person, type: string) =>
  (await get<NotificationPageDto>(who, '/notifications')).items.filter((n) => n.type === type);
export async function upload(who: Person, path: string) {
  const form = new FormData();
  form.append('file', new File([PNG], 'layout.png', { type: 'image/png' }));
  return who.client.raw('POST', path, { body: form });
}

export const contact = (extra: Record<string, unknown> = {}) => ({
  group: 'external',
  role: 'civil_defence',
  name: 'Civil defence',
  phone: '998',
  ...extra,
});
export const addContact = (t: Team, extra: Record<string, unknown> = {}, who = t.officer) =>
  post<{ items: ProjectContactDto[] }>(who, at(t, '/contacts'), contact(extra));

export const content = (extra: Record<string, unknown> = {}) => ({
  alarm: 'Three long blasts of the site siren',
  assemblyPoints: [{ key: 'a1', name: 'Gate 3', directions: 'By the guard house' }],
  hospital: { name: 'King Fahad Hospital', directions: 'Exit 9, 12 minutes', phone: '+966112345678' },
  scenarios: [
    {
      key: 's1',
      kind: 'fire',
      title: 'Fire',
      steps: [{ text: 'Raise the alarm', who: 'Everyone' }, { text: 'Walk to Gate 3' }],
    },
  ],
  ...extra,
});
export async function save(t: Team, plan: EmergencyPlanDto, extra: Record<string, unknown> = {}, who = t.officer) {
  return who.client.call<EmergencyPlanDto>('PUT', at(t, `/plan/${plan.id}`), {
    body: {
      version: plan.version,
      language: 'en',
      content: content(),
      fireIntervalMonths: 6,
      evacuationIntervalMonths: 12,
      ...extra,
    },
  });
}
export const step = (t: Team, who: Person, plan: EmergencyPlanDto, transition: string, extra = {}) =>
  post<EmergencyPlanDto>(who, at(t, `/plan/${plan.id}/transitions`), {
    transition,
    version: plan.version,
    ...extra,
  });
export const reviewOn = () => addIsoMonths(today(), 12);
export async function approved(t: Team, extra: Record<string, unknown> = {}): Promise<EmergencyPlanDto> {
  const draft = must(await post<EmergencyPlanDto>(t.officer, at(t, '/plan')), 201);
  const saved = must(await save(t, draft, extra));
  const submitted = must(await step(t, t.officer, saved, 'submit'));
  return must(await step(t, t.pm, submitted, 'approve', { reviewOn: reviewOn() }));
}

export const drills = (t: Team, rest = '') => at(t, `/drills${rest}`);
export async function held(t: Team, extra: Record<string, unknown> = {}, who = t.officer): Promise<DrillDto> {
  return must(
    await post<DrillDto>(who, drills(t), {
      mode: 'record',
      type: 'fire',
      title: 'Fire drill, block A',
      heldAt: Date.now() - 60 * MIN,
      ...extra,
    }),
    201,
  );
}
export const results = (drill: DrillDto, extra: Record<string, unknown> = {}) => ({
  version: drill.version,
  alarmAt: (drill.heldAt ?? 0) + 2 * MIN,
  accountedAt: (drill.heldAt ?? 0) + 11 * MIN,
  endedAt: (drill.heldAt ?? 0) + 20 * MIN,
  result: 'satisfactory',
  wentWell: 'Everyone left quickly',
  ...extra,
});
export async function closedDrill(t: Team, extra: Record<string, unknown> = {}): Promise<DrillDto> {
  let drill = await held(t, extra);
  drill = must(await post<DrillDto>(t.officer, drills(t, `/${drill.id}/participants`), { userId: t.worker.id }), 201);
  drill = must(await patch<DrillDto>(t.officer, drills(t, `/${drill.id}`), results(drill)));
  return must(
    await post<DrillDto>(t.officer, drills(t, `/${drill.id}/transitions`), {
      transition: 'close',
      version: drill.version,
    }),
  );
}

export const logs = (t: Team, rest = '') => at(t, `/responses${rest}`);
export const start = (t: Team, who = t.supervisor, extra: Record<string, unknown> = {}) =>
  post<ResponseDto>(who, logs(t), { type: 'fire', title: 'Fire in cable store', ...extra });
