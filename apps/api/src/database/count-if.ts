import { type SQL, sql } from 'drizzle-orm';

/** Rows of the statement that meet a condition: several counts in one pass. */
export function countIf(condition: SQL | undefined): SQL<number> {
  return sql<number>`coalesce(sum(case when ${condition ?? sql`1`} then 1 else 0 end), 0)`;
}
