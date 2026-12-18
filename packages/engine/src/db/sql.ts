import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

/**
 * @name sqlList
 * @description Values as bound parameters separated by commas, for an `IN (...)` or `ARRAY[...]`.
 *
 * @example
 * sql`name IN (${sqlList(["pageview", "click"])})`;
 */
export function sqlList(values: readonly unknown[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

/**
 * @name projectIn
 * @description A condition that keeps rows of the given projects, and none when the list is empty.
 *
 * @example
 * projectIn(sql`e.project_id`, ["spoar"]);
 */
export function projectIn(column: SQL, ids: readonly string[]): SQL {
  return ids.length > 0 ? sql`${column} IN (${sqlList(ids)})` : sql`false`;
}
