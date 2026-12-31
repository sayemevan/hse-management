import { and, asc, eq } from 'drizzle-orm';

import {
  exportWords,
  forIds,
  groupBy,
  inOrder,
  listExport,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { project, ProjectDirectory } from '../project';
import { currentAssignment, memberConditions, memberOrder } from './workforce.repository';
import { workforceAssignment, workforceListItem, workforceMember } from './workforce.schema';

const PERSONAL = 'workforce.personal.view';
const CONTACTS = 'workforce.contacts.view';

/**
 * US-070: the workforce directory. Phone numbers, contacts, identity numbers, nationality and
 * medical data are never read here, whoever asks.
 */
export const workforceListExport = listExport('workforce.list', {
  title: 'workforceList',
  table: workforceMember,
  id: workforceMember.id,
  rows: ({ company, filters, viewer }) => ({
    where: memberConditions(
      company.id,
      {
        attention: filters.attention,
        archived: filters.archived,
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.position ? { positionId: filters.position } : {}),
        ...(filters.nationality ? { nationality: filters.nationality } : {}),
        ...(filters.project ? { projectId: filters.project } : {}),
      },
      {
        today: viewer.today,
        personal: viewer.company.has(PERSONAL),
        contacts: viewer.company.has(CONTACTS),
      },
    ),
    order: memberOrder(filters),
  }),
  // Who "needs attention" depends on what this person may read.
  needs: ({ filters, viewer }) =>
    filters.attention ? [PERSONAL, CONTACTS].filter((name) => viewer.company.has(name)) : [],
  filters: async (input) => {
    const { filters, db, company } = input;
    const { filterOf, filter, on, typed, label, say } = exportWords(input);
    const [position, found] = await Promise.all([
      filters.position
        ? db
            .select({ name: workforceListItem.name, seed: workforceListItem.seedKey })
            .from(workforceListItem)
            .where(
              and(
                eq(workforceListItem.id, filters.position),
                eq(workforceListItem.companyId, company.id),
              ),
            )
            .get()
        : undefined,
      filters.project ? new ProjectDirectory(db).get(company.id, filters.project) : null,
    ]);
    return [
      filterOf('status', 'workforceStatus', filters.status),
      filterOf('category', 'workforceCategory', filters.category),
      filter(
        'position',
        position && (position.seed ? label('workforceSeed', position.seed) : position.name),
        filters.position !== undefined,
      ),
      filter('nationality', say('usedNotNamed'), filters.nationality !== undefined),
      filter('project', found && `${found.code} · ${found.name}`, filters.project !== undefined),
      on('needsAttention', filters.attention),
      on('archivedPeople', filters.archived),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { db, viewer } = input;
    const { column, label } = exportWords(input);
    const [rows, assignments] = await Promise.all([
      inOrder(ids, (group) =>
        db
          .select({
            id: workforceMember.id,
            fullName: workforceMember.fullName,
            employeeId: workforceMember.employeeId,
            employer: workforceMember.employer,
            category: workforceMember.category,
            status: workforceMember.status,
            position: workforceListItem.name,
            seed: workforceListItem.seedKey,
          })
          .from(workforceMember)
          .innerJoin(workforceListItem, eq(workforceListItem.id, workforceMember.jobPositionId))
          .where(inJson(workforceMember.id, group))
          .all(),
      ),
      forIds(ids, (group) =>
        db
          .select({ memberId: workforceAssignment.workforceMemberId, code: project.code })
          .from(workforceAssignment)
          .innerJoin(project, eq(project.id, workforceAssignment.projectId))
          .where(
            and(
              inJson(workforceAssignment.workforceMemberId, group),
              currentAssignment(viewer.today),
            ),
          )
          .orderBy(asc(project.code))
          .all(),
      ),
    ]);
    const projectsOf = groupBy(assignments, ({ memberId }) => memberId);
    return {
      columns: [
        // The name the list is sorted by, in either script.
        column('name'),
        column('employeeId', 'reference'),
        column('employer'),
        column('position'),
        column('category', 'status'),
        column('status', 'status'),
        column('projects', 'reference'),
      ],
      rows: rows.map((row) => [
        row.fullName,
        row.employeeId,
        row.employer,
        row.seed ? label('workforceSeed', row.seed) : row.position,
        label('workforceCategory', row.category),
        label('workforceStatus', row.status),
        [...new Set((projectsOf.get(row.id) ?? []).map(({ code }) => code))].join(', '),
      ]),
    };
  },
});
