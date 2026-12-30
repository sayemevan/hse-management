# US-108 — Emergency Equipment

| Field    | Value                                                                                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 13 — Emergency Management (Doc 28, story added per O-285)                                                                                                             |
| Priority | Must                                                                                                                                                                       |
| Status   | Approved                                                                                                                                                                   |
| Sources  | Doc 28 "Emergency Equipment Register", rule 3 "Emergency equipment inspections should be traceable"; Sprint 15 (US-095 – US-100); T-129, T-146; O-264, O-271, O-284, O-299 |

## Business Goal

Everyone knows where the nearest extinguisher, first-aid kit and spill kit are, and that they were checked.

## User Story

As a **Safety Officer**, I want to see all emergency equipment of the project with its place and last inspection, so that nothing is missing or out of date when it is needed.

## Description

Emergency equipment is registered, inspected, scheduled and taken out of service in the **Sprint 15 equipment register**. This story marks which categories are emergency equipment and gives them their own view (T-146).

### Categories (O-299)

`equipment_category` gains **Emergency equipment: yes / no** on the category form. Seeded:

| Category                      | Arabic                         | Default schedule                      | New                         |
| ----------------------------- | ------------------------------ | ------------------------------------- | --------------------------- |
| Fire extinguishers            | طفايات الحريق                  | Fire extinguisher inspection, 1 month | No, marked by the migration |
| First-aid kits                | حقائب الإسعافات الأولية        | First-aid kit check, 1 month          | Yes                         |
| AEDs (defibrillators)         | أجهزة إزالة الرجفان القلبي     | —                                     | Yes                         |
| Fire hose reels and blankets  | بكرات خراطيم وبطانيات الحريق   | —                                     | Yes                         |
| Spill kits                    | حقائب مكافحة الانسكاب          | Spill kit check, 1 month              | Yes                         |
| Eyewash stations and showers  | محطات غسيل العيون والدش الطارئ | —                                     | Yes                         |
| Alarms and emergency lighting | أجهزة الإنذار وإضاءة الطوارئ   | —                                     | Yes                         |

As with the event types (PLT-41), companies that already have categories get the new ones once, by seed key; a taken name or the limit of 50 skips one.

### Templates (no approval, texts for PO review; C = critical)

**First-aid kit check** — فحص حقيبة الإسعافات الأولية: In its marked place and easy to reach (في مكانها المحدد ويسهل الوصول إليها) · Contents complete against the list (المحتويات مكتملة حسب القائمة) **C** · Nothing past its expiry date (لا توجد مواد منتهية الصلاحية) **C** · Clean and dry (نظيفة وجافة) · Name of the first aider displayed (اسم المسعف معروض).

**Spill kit check** — فحص حقيبة مكافحة الانسكاب: In its marked place and easy to reach (في مكانها المحدد ويسهل الوصول إليها) · Absorbents complete and dry (المواد الماصة مكتملة وجافة) **C** · Gloves and goggles included (القفازات والنظارات موجودة) · Bags and ties for used material included (أكياس وأربطة للمواد المستعملة موجودة) · Seal unbroken (الختم سليم).

### Emergency equipment list

**Emergency → Equipment**: the project's items in marked categories, **grouped by Area**, items without a place last under "No place set". Each shows asset code, name, category, place, availability, last passed inspection and warnings, and opens the equipment page of Sprint 15. Filters: category, "Needs attention" (Do not use, inspection overdue, no place set).

The Emergency tab shows the counts "24 items · 1 do not use · 3 overdue · 2 without a place".

**Add** opens the existing form with the marked categories first and **asks for a place**. It can be left empty after a warning.

## Actors

Everyone with `projects.emergency.view` and `projects.equipment.view`; equipment managers.

## Preconditions

- Sprint 15 register. The item is assigned to the project today.

## User Flow

1. The Safety Officer adds first-aid kit `FA-03` in Block B → its monthly check is scheduled.
2. A month later it is due → **Start inspection** (offline too) → an item is past its expiry date (critical) → `FA-03` is "Do not use" until it is refilled and returned to service.

## Functional Requirements

The system shall:

1. Mark categories, and list project items of marked categories with their place.
2. Use Sprint 15 availability, warnings, schedules, holds and history without a copy.
3. Add the seeded categories and templates once per company.
4. Group by Area and count items without a place.

## Validation Rules

As US-095. Marking or unmarking a category takes effect at once for all its items.

## Permission Rules

List: `projects.emergency.view` **and** `projects.equipment.view`; without the second the section is hidden. Changes: the Sprint 15 permissions. Categories: `equipment.settings.manage`.

## Database Impact

`equipment_category.emergency` (default no). `EquipmentDirectory.listForProject` returns `emergency`, place, last passed inspection and warnings.

## API Requirements

- `GET /api/v1/projects/{projectId}/emergency/equipment?category=&attention=` → groups and counts.

## UI Requirements

- The place is the first line of each card, because "where is it?" is the question in an emergency.
- "Do not use" in words with an icon.

## Error Handling

As Sprint 15.

## Notifications

As Sprint 15 (`equipment.due`); no second reminder from the emergency module.

## Audit Requirements

`equipment_category.updated` includes the mark; `inspection_template.seeded`.

## Acceptance Criteria

- Doc 28 rule 3: from each item, every inspection can be opened with its date, inspector and result.
- Doc 28 rule 1: the list shows only items on this project today.
- An existing company's own category "First-aid kits" isn't duplicated.
- Every Sprint 15 test passes unchanged.

## Test Scenarios

- **Positive:** seeded in new and existing companies; marked custom category; groups; counts equal the list; an unsafe check gives "Do not use" on both pages.
- **Negative:** item of another project; ended assignment; retired item; reader without `projects.equipment.view`.

## Future Improvements

Items on a site map; the list in the offline pack; expiry dates of contents.
