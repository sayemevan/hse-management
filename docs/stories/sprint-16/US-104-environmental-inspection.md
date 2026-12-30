# US-104 — Environmental Inspection

| Field    | Value                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 12 — Environmental Management (Doc 27, numbered per O-285)                                        |
| Priority | Must                                                                                                   |
| Status   | Approved                                                                                               |
| Sources  | Doc 27 "Environmental Inspection"; Doc 10 §3; Sprint 10 engine; T-76, T-80, T-143; O-141, O-271, O-295 |

## Business Goal

Companies can check environmental conditions from the first day with ready checklists, in the inspection tool they already know.

## User Story

As a **Safety Officer**, I want ready environmental checklists, so that I can inspect fuel storage and waste areas without building templates first.

## Description

An environmental inspection is an ordinary inspection whose template is in the category **Environmental Inspection** (seed key `environmental`, exists since Sprint 10). Planning, offline capture, photos, findings, approval and actions are unchanged.

### Starter templates (O-295)

Three published templates, added once per company with `seedTemplates` when the environment pages, the template list or the inspection start list is first read. Skipped when the name is taken. **C** = critical item. Texts for PO review.

**Site environmental inspection** — التفتيش البيئي للموقع (needs approval)

| Item                                       | Arabic                                    |     |
| ------------------------------------------ | ----------------------------------------- | --- |
| Dust controlled on roads and work areas    | الغبار تحت السيطرة على الطرق ومناطق العمل |     |
| No oil or fuel on the ground               | لا يوجد زيت أو وقود على الأرض             | C   |
| Drains protected and clear                 | مصارف المياه محمية وغير مسدودة            | C   |
| Concrete washout only in the marked area   | غسل الخرسانة في المنطقة المخصصة فقط       |     |
| Noise controls in place                    | وسائل التحكم في الضوضاء موجودة            |     |
| No waste burnt or buried on site           | لا يتم حرق النفايات أو دفنها في الموقع    | C   |
| Vehicles don't carry mud onto public roads | المركبات لا تنقل الطين إلى الطرق العامة   |     |
| Trees and protected areas undamaged        | الأشجار والمناطق المحمية سليمة            |     |

**Fuel and chemical storage inspection** — تفتيش تخزين الوقود والمواد الكيميائية (needs approval)

| Item                                        | Arabic                                |     |
| ------------------------------------------- | ------------------------------------- | --- |
| Tanks and drums free of leaks               | الخزانات والبراميل خالية من التسرب    | C   |
| Secondary containment sound and empty       | حوض الاحتواء الثانوي سليم وفارغ       | C   |
| Containers closed and labelled              | العبوات مغلقة وعليها ملصقات تعريفية   |     |
| Safety data sheets available                | صحائف بيانات السلامة متوفرة           |     |
| Substances that react together stored apart | المواد المتفاعلة مخزنة بعيداً عن بعضها | C   |
| Spill kit nearby and complete               | حقيبة مكافحة الانسكاب قريبة ومكتملة   |     |
| Fire extinguisher nearby, in date           | طفاية الحريق قريبة وسارية الصلاحية    |     |
| No smoking signs displayed                  | لافتات منع التدخين معروضة             |     |

**Waste storage area inspection** — تفتيش منطقة تخزين النفايات (no approval)

| Item                                             | Arabic                                     |     |
| ------------------------------------------------ | ------------------------------------------ | --- |
| Waste sorted into the right containers           | النفايات مفرزة في الحاويات الصحيحة         |     |
| Containers labelled and not overfull             | الحاويات عليها ملصقات وغير ممتلئة فوق حدها |     |
| Hazardous waste stored apart, covered and closed | النفايات الخطرة مخزنة منفصلة ومغطاة ومغلقة | C   |
| No leaks around the containers                   | لا يوجد تسرب حول الحاويات                  | C   |
| Area clean and free of pests                     | المنطقة نظيفة وخالية من الحشرات والقوارض   |     |
| Access for the collection truck clear            | مدخل شاحنة الجمع خالٍ من العوائق            |     |

### On the Environment tab

A section **Inspections**: the project's inspections in this category (planned, open, last 5 closed) and **Start inspection**, which opens the existing start screen with these templates first. The start screen gains a category filter, which also works offline from the template pack.

A failed item becomes a finding, and its action has the topic `environment` (T-143).

## Actors

Inspectors, planners, approvers.

## Preconditions

- Sprint 10 permissions. Offline: template pack on the device.

## User Flow

1. **Environment → Start inspection** → Fuel and chemical storage inspection → fails "Secondary containment sound and empty" with a photo → submits.
2. The approver raises the action "Empty and repair the bund" → it is listed under Environmental actions.

## Functional Requirements

The system shall:

1. Add each template once per company, in both languages, published.
2. Filter inspections by category, with today's visibility rules.
3. Offer environmental templates first when started from the Environment tab.
4. Set the topic on actions from these findings.

## Validation Rules

As Sprint 10. `category` must be a category of the company.

## Permission Rules

As Sprint 10 (`projects.inspections.*`). Editing templates: existing permission.

## Database Impact

None. Seed keys `environment_site`, `environment_storage`, `environment_waste_area`.

## API Requirements

- `GET /api/v1/projects/{projectId}/inspections?category=` (extended).

## UI Requirements

- The section shows number, template, date and result in words, and links to the inspection.

## Error Handling

As Sprint 10.

## Notifications

As Sprint 10.

## Audit Requirements

`inspection_template.seeded` for each template.

## Acceptance Criteria

- Doc 27 "Environmental Inspection" can be done on the first day, in both languages, offline too.
- A template the company renamed or retired isn't added again.
- Inspections of other categories don't appear on the Environment tab.
- Every Sprint 10 test passes unchanged.

## Test Scenarios

- **Positive:** new and existing company; taken name; offline capture; finding → action with topic; category filter.
- **Negative:** reader without `projects.inspections.view` sees only their own; retired category; read-only company.

## Future Improvements

Repeating environmental inspections for a place, not only for equipment; readings (noise, dust) as measured values.
