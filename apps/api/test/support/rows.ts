import type { IntegrationEnv } from './test-env';

/** Writes one row; the other required columns get an empty value. For tests that only read. */
export function rowHelpers(harness: () => IntegrationEnv) {
  const required = new Map<string, { name: string; type: string }[]>();
  return async function insert(table: string, values: Record<string, unknown>): Promise<string> {
    const { DB } = harness().env;
    let columns = required.get(table);
    if (!columns) {
      const info = await DB.prepare(`PRAGMA table_info(${table})`).all<{
        name: string;
        type: string;
        notnull: number;
        dflt_value: string | null;
      }>();
      columns = info.results.filter((c) => c.notnull === 1 && c.dflt_value === null);
      required.set(table, columns);
    }
    const id = crypto.randomUUID();
    const row: Record<string, unknown> = { id };
    for (const { name, type } of columns)
      if (name !== 'id') row[name] = type.toLowerCase() === 'integer' ? 0 : '';
    Object.assign(row, values);
    const names = Object.keys(row);
    await DB.prepare(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
    )
      .bind(...Object.values(row))
      .run();
    return String(row.id);
  };
}
